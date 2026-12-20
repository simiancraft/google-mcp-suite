import { describe, expect, it } from 'bun:test';
// The real client from its own file: services.probe.test.ts replaces the package root with
// mock.module for the whole test process, so a root import gets the mock in some file orders.
import { sheets_v4 } from '@googleapis/sheets/build/v4.js';
import { OAuth2Client } from 'google-auth-library';
import type { AnyOperation } from '../../../lib/operation.js';
import { SOURCE_META_KEY } from '../../../lib/operation.js';
import { callOperation, toolDefinitions } from '../../../lib/server.js';
import { type StubRequest, stubServer } from '../../../lib/testing/stub-server.js';
import { handler } from './handler.js';
import { get_spreadsheet } from './index.js';
import { schema } from './schema.js';

// The resource as REST answers an unmasked read: metadata REST's own way,
// with fields no curated projection carries (the theme, a chart, a table).
const metadata = {
  spreadsheetId: 'sheet-1',
  spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-1/edit',
  properties: {
    title: 'Budget',
    locale: 'en_US',
    timeZone: 'America/Chicago',
    spreadsheetTheme: { primaryFontFamily: 'Arial' },
  },
  sheets: [
    {
      properties: {
        sheetId: 0,
        title: 'Q3',
        index: 0,
        sheetType: 'GRID',
        gridProperties: { rowCount: 1000, columnCount: 26, frozenRowCount: 1 },
      },
      charts: [{ chartId: 7, spec: { title: 'Spend' } }],
      tables: [{ tableId: 't1', name: 'Orders' }],
    },
    { properties: { sheetId: 4, title: 'Notes', index: 1, sheetType: 'GRID' } },
  ],
  namedRanges: [{ namedRangeId: 'n1', name: 'Totals', range: { sheetId: 0 } }],
};
// One GridData block per requested range, in request order, as REST returns them.
const gridOf = (...blocks: { startRow?: number; startColumn?: number; text: string }[]) =>
  blocks.map(({ text, ...start }) => ({
    ...start,
    rowData: [{ values: [{ formattedValue: text, userEnteredValue: { stringValue: text } }] }],
  }));
const comments = [
  {
    commentId: 'c1',
    anchorId: 'a1',
    status: 'OPEN',
    headPost: { postId: 'p1', content: 'Check this total' },
  },
];
const commentAnchors = [{ anchorId: 'a1', range: { sheetId: 0, startRowIndex: 4 } }];
// What Google answers for a spreadsheet the account cannot read.
const notFound = {
  error: { code: 404, message: 'Requested entity was not found.', status: 'NOT_FOUND' },
};

function fakeSheets(data: Record<string, unknown>) {
  const calls: unknown[] = [];
  const get = async (params: unknown) => {
    calls.push(params);
    return { data };
  };
  return { sheets: { spreadsheets: { get } } as unknown as sheets_v4.Sheets, calls };
}

/** Drive `run` with the real Sheets client pointed at a loopback stub. */
async function overTheWire<T>(
  answer: { status: number; body: unknown },
  run: (sheets: sheets_v4.Sheets) => Promise<T>,
): Promise<{ outcome: T; received: StubRequest[] }> {
  const stub = await stubServer(() => answer);
  const auth = new OAuth2Client();
  auth.setCredentials({ access_token: 'stub-token' });
  try {
    const sheets = new sheets_v4.Sheets({ auth, fetchImplementation: stub.fetchImplementation });
    return { outcome: await run(sheets), received: stub.requests };
  } finally {
    await stub.close();
  }
}

/** The request line of the one GET the stub received: its path and its query, in order. */
function requestLine(received: StubRequest[]) {
  expect(received).toHaveLength(1);
  const url = new URL(received[0]?.path ?? '', 'http://stub');
  return {
    method: received[0]?.method,
    path: url.pathname,
    query: [...url.searchParams.entries()],
    body: received[0]?.body.length,
  };
}

describe('get_spreadsheet', () => {
  it('reads default metadata with the ID alone: no mask, no grid flag, no comment mode', async () => {
    const { sheets, calls } = fakeSheets(metadata);
    const result = await handler(sheets, schema.input.parse({ spreadsheetId: 'sheet-1' }));
    expect(calls).toStrictEqual([{ spreadsheetId: 'sheet-1' }]);
    expect(schema.output.parse(result)).toStrictEqual({ content: metadata });
    expect(result).not.toHaveProperty('content.comments');
    expect(result).not.toHaveProperty('content.sheets.0.data');
  });

  it('sends an explicit false grid flag and an omitted comment mode the same as the defaults', async () => {
    const { sheets, calls } = fakeSheets(metadata);
    const args = schema.input.parse({
      spreadsheetId: 'sheet-1',
      includeGridData: false,
      commentsIncluded: false,
    });
    expect(schema.output.parse(await handler(sheets, args))).toStrictEqual({ content: metadata });
    expect(calls).toStrictEqual([{ spreadsheetId: 'sheet-1', includeGridData: false }]);
  });

  it('forwards several ranges in order and returns their grid blocks as REST ordered them', async () => {
    const ranges = ['Q3!A1:B2', 'Q3!D5', 'Notes!A1'];
    const data = {
      ...metadata,
      sheets: [
        {
          ...metadata.sheets[0],
          data: gridOf({ text: 'Item' }, { startRow: 4, startColumn: 3, text: '42' }),
        },
        { ...metadata.sheets[1], data: gridOf({ text: 'Draft' }) },
      ],
    };
    const { sheets, calls } = fakeSheets(data);
    const result = await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', ranges, includeGridData: true }),
    );
    expect(calls).toStrictEqual([{ spreadsheetId: 'sheet-1', includeGridData: true, ranges }]);
    expect(schema.output.parse(result)).toStrictEqual({ content: data });
  });

  it('forwards ranges without grid data, bounding a metadata read', async () => {
    const data = { ...metadata, sheets: [metadata.sheets[1]] };
    const { sheets, calls } = fakeSheets(data);
    const result = await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', ranges: ['Notes!A1'] }),
    );
    expect(calls).toStrictEqual([{ spreadsheetId: 'sheet-1', ranges: ['Notes!A1'] }]);
    expect(schema.output.parse(result)).toStrictEqual({ content: data });
  });

  it('joins a selective mask into one REST mask and still forwards the grid flag beside it', async () => {
    const fields = ['sheets.properties.title', 'sheets.data.rowData.values.formattedValue'];
    // REST ignores includeGridData beside a mask and returns what the mask names.
    const data = {
      sheets: [
        {
          properties: { title: 'Q3' },
          data: [{ rowData: [{ values: [{ formattedValue: 'Item' }] }] }],
        },
      ],
    };
    const { sheets, calls } = fakeSheets(data);
    const result = await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', fields, includeGridData: true }),
    );
    expect(calls).toStrictEqual([
      {
        spreadsheetId: 'sheet-1',
        includeGridData: true,
        fields: 'sheets.properties.title,sheets.data.rowData.values.formattedValue',
      },
    ]);
    expect(schema.output.parse(result)).toStrictEqual({ content: data });
  });

  it('sends a mask as given: one path unchanged, an empty list as no mask', async () => {
    const one = fakeSheets({ sheets: [{ properties: { sheetId: 0 } }] });
    await handler(
      one.sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', fields: ['sheets.properties.sheetId'] }),
    );
    expect(one.calls).toStrictEqual([
      { spreadsheetId: 'sheet-1', fields: 'sheets.properties.sheetId' },
    ]);

    const none = fakeSheets(metadata);
    await handler(none.sheets, schema.input.parse({ spreadsheetId: 'sheet-1', fields: [] }));
    expect(none.calls).toStrictEqual([{ spreadsheetId: 'sheet-1' }]);
  });

  it('asks REST for comments when they are included and returns threads and anchors', async () => {
    const data = {
      ...metadata,
      commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED',
      comments,
      sheets: [{ ...metadata.sheets[0], commentAnchors }, metadata.sheets[1]],
    };
    const { sheets, calls } = fakeSheets(data);
    const result = await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', commentsIncluded: true }),
    );
    expect(calls).toStrictEqual([
      { spreadsheetId: 'sheet-1', commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' },
    ]);
    expect(schema.output.parse(result)).toStrictEqual({ content: data });
    expect(result.content?.['comments']).toStrictEqual(comments);
  });

  it('leaves a mask alone when comments are included, adding no comment paths to it', async () => {
    const { sheets, calls } = fakeSheets({ comments });
    await handler(
      sheets,
      schema.input.parse({
        spreadsheetId: 'sheet-1',
        commentsIncluded: true,
        fields: ['comments'],
      }),
    );
    expect(calls).toStrictEqual([
      {
        spreadsheetId: 'sheet-1',
        fields: 'comments',
        commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED',
      },
    ]);
  });

  it('adds no comment path to a mask that names none, even with comments included', async () => {
    const { sheets, calls } = fakeSheets({ sheets: [{ properties: { title: 'Q3' } }] });
    const result = await handler(
      sheets,
      schema.input.parse({
        spreadsheetId: 'sheet-1',
        commentsIncluded: true,
        fields: ['sheets.properties.title'],
      }),
    );
    expect(calls).toStrictEqual([
      {
        spreadsheetId: 'sheet-1',
        fields: 'sheets.properties.title',
        commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED',
      },
    ]);
    expect(result).toStrictEqual({ content: { sheets: [{ properties: { title: 'Q3' } }] } });
  });

  it('returns exactly what Google returned, an empty resource included', async () => {
    const { sheets } = fakeSheets({});
    const result = await handler(sheets, schema.input.parse({ spreadsheetId: 'sheet-1' }));
    expect(schema.output.parse(result)).toStrictEqual({ content: {} });
  });

  it('sends one GET with no query when only the ID is given', async () => {
    const { outcome, received } = await overTheWire({ status: 200, body: metadata }, (sheets) =>
      handler(sheets, schema.input.parse({ spreadsheetId: 'sheet-1' })),
    );
    expect(requestLine(received)).toStrictEqual({
      method: 'GET',
      path: '/v4/spreadsheets/sheet-1',
      query: [],
      body: 0,
    });
    expect(schema.output.parse(outcome)).toStrictEqual({ content: metadata });
  });

  it('sends every argument as REST query parameters, ranges repeated in order', async () => {
    const { received } = await overTheWire({ status: 200, body: metadata }, (sheets) =>
      handler(
        sheets,
        schema.input.parse({
          spreadsheetId: 'sheet-1',
          includeGridData: true,
          fields: ['sheets.properties', 'sheets.data.rowData.values.note', 'comments'],
          ranges: ['Q3!A1:B2', 'Notes!A1'],
          commentsIncluded: true,
        }),
      ),
    );
    const { method, path, query } = requestLine(received);
    expect({ method, path }).toStrictEqual({ method: 'GET', path: '/v4/spreadsheets/sheet-1' });
    const expected: [string, string][] = [
      ['includeGridData', 'true'],
      ['ranges', 'Q3!A1:B2'],
      ['ranges', 'Notes!A1'],
      ['fields', 'sheets.properties,sheets.data.rowData.values.note,comments'],
      ['commentsViewMode', 'COMMENTS_VIEW_MODE_INCLUDED'],
    ];
    expect([...query].sort()).toStrictEqual(expected.sort());
    expect(query.filter(([key]) => key === 'ranges').map(([, value]) => value)).toStrictEqual([
      'Q3!A1:B2',
      'Notes!A1',
    ]);
  });

  it('requires spreadsheetId and rejects keys and types outside the MCP contract', () => {
    const valid = { spreadsheetId: 'sheet-1' };
    expect(schema.input.safeParse(valid).success).toBe(true);
    expect(
      schema.input.safeParse({
        ...valid,
        includeGridData: true,
        fields: ['sheets.properties.title'],
        ranges: ['A1'],
        commentsIncluded: true,
      }).success,
    ).toBe(true);
    expect(schema.input.safeParse({ ...valid, fields: [], ranges: [] }).success).toBe(true);
    expect(schema.input.safeParse({}).success).toBe(false);
    expect(schema.input.safeParse({ ...valid, fields: 'sheets.properties' }).success).toBe(false);
    expect(schema.input.safeParse({ ...valid, ranges: 'A1' }).success).toBe(false);
    expect(schema.input.safeParse({ ...valid, includeGridData: 'true' }).success).toBe(false);
    expect(schema.input.safeParse({ ...valid, commentsIncluded: 1 }).success).toBe(false);
    expect(schema.input.safeParse({ ...valid, includeGridDta: true }).success).toBe(false);
    // The REST method's comment argument belongs to rest_get_spreadsheet.
    expect(
      schema.input.safeParse({ ...valid, commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' }).success,
    ).toBe(false);
    expect(schema.input.safeParse({ ...valid, excludeTablesInBandedRanges: true }).success).toBe(
      false,
    );
  });

  // The definition is exercised alone, through a registry that exists only
  // here; service.test.ts covers it in the served surface, beside the methods.
  describe('as a served definition', () => {
    const registry: Record<string, AnyOperation<sheets_v4.Sheets>> = { get_spreadsheet };

    it('lists the transcribed name, schemas, hints, and source', () => {
      const [definition, ...rest] = toolDefinitions(registry);
      expect(rest).toHaveLength(0);
      expect(definition).toMatchObject({
        name: 'get_spreadsheet',
        description: get_spreadsheet.description,
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        },
        _meta: {
          [SOURCE_META_KEY]:
            'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/get_spreadsheet',
        },
        inputSchema: {
          type: 'object',
          required: ['spreadsheetId'],
          additionalProperties: false,
          properties: {
            spreadsheetId: { type: 'string' },
            includeGridData: { type: 'boolean' },
            fields: { type: 'array', items: { type: 'string' } },
            ranges: { type: 'array', items: { type: 'string' } },
            commentsIncluded: { type: 'boolean' },
          },
        },
        outputSchema: {
          type: 'object',
          properties: {
            content: {
              type: 'object',
              propertyNames: { type: 'string' },
              additionalProperties: {},
            },
          },
        },
      });
      expect(Object.keys(definition?.inputSchema.properties ?? {})).toStrictEqual([
        'spreadsheetId',
        'includeGridData',
        'fields',
        'ranges',
        'commentsIncluded',
      ]);
      // Google's served output schema requires no member, so neither does this one.
      expect(definition?.outputSchema).not.toHaveProperty('required');
      expect(schema.output.parse({})).toStrictEqual({});
      expect(definition?.outputSchema).not.toHaveProperty('properties.content.properties');
    });

    it("carries the reference page's whole description", () => {
      expect(get_spreadsheet.description.split('\n')).toStrictEqual([
        'Returns the spreadsheet content for the given spreadsheet.',
        'Returns titles, sheet names, grid properties, and other metadata for the given spreadsheet ID. Also returns full grid data if requested.',
        '',
        'Corresponds to spreadsheets.get in the REST API:',
        'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/get',
        '',
        'Schema:',
        '- `spreadsheetId` (string, required): The ID of the spreadsheet to request.',
        '- `includeGridData` (boolean, optional): True if grid data should be returned. Defaults to false.',
        '- `fields` (array of strings, optional): Field masks specifying which properties to return (e.g. `["sheets.properties.sheetId", "sheets.properties.title"]`).',
        '- `commentsIncluded` (boolean, optional): If true, comments will be included in the response. Defaults to false.',
        '- `ranges` (array of strings, optional): The A1 or R1C1 ranges to retrieve from the spreadsheet. If not specified, the entire spreadsheet is returned.',
      ]);
    });

    it('dispatches a call and returns the resource as structured content', async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: metadata }, (sheets) =>
        callOperation(registry, sheets, 'get_spreadsheet', {
          spreadsheetId: 'sheet-1',
          fields: ['spreadsheetId', 'sheets.properties'],
        }),
      );
      expect(outcome.isError).toBeUndefined();
      expect(outcome.structuredContent).toStrictEqual({ content: metadata });
      expect(requestLine(received).query).toStrictEqual([
        ['fields', 'spreadsheetId,sheets.properties'],
      ]);
    });

    it("refuses the REST method's arguments before any request is sent", async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: metadata }, (sheets) =>
        callOperation(registry, sheets, 'get_spreadsheet', {
          spreadsheetId: 'sheet-1',
          commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED',
        }),
      );
      expect(outcome.isError).toBe(true);
      expect(JSON.stringify(outcome.content)).toContain('commentsViewMode');
      expect(received).toHaveLength(0);
    });

    it("answers an upstream rejection with Google's message, after a single call", async () => {
      const { outcome, received } = await overTheWire({ status: 404, body: notFound }, (sheets) =>
        callOperation(registry, sheets, 'get_spreadsheet', { spreadsheetId: 'missing' }),
      );
      expect(outcome.isError).toBe(true);
      expect(outcome.content).toStrictEqual([
        { type: 'text', text: 'Error: Requested entity was not found.' },
      ]);
      expect(received).toHaveLength(1);
    });
  });
});
