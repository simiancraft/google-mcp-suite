import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
// The real client from its own file: services.probe.test.ts replaces the package root with
// mock.module for the whole test process, so a root import gets the mock in some file orders.
import { sheets_v4 } from '@googleapis/sheets/build/v4.js';
import { OAuth2Client } from 'google-auth-library';
import type { AnyOperation } from '../../../lib/operation.js';
import { SOURCE_META_KEY } from '../../../lib/operation.js';
import { callOperation, toolDefinitions } from '../../../lib/server.js';
import { type StubRequest, stubServer } from '../../../lib/testing/stub-server.js';
import { handler } from './handler.js';
import { update_spreadsheet } from './index.js';
import { schema } from './schema.js';

// A curated kind, a kind no purpose-named operation sends, a kind carrying
// the deprecated column-keyed criteria map, and a second curated kind.
const requests = [
  {
    insertDimension: {
      range: { sheetId: 0, dimension: 'ROWS', startIndex: 1, endIndex: 3 },
      inheritFromBefore: true,
    },
  },
  {
    addTable: {
      table: {
        name: 'Orders',
        range: { sheetId: 0, startRowIndex: 0, endRowIndex: 5, startColumnIndex: 0 },
        columnProperties: [{ columnIndex: 0, columnName: 'Item', columnType: 'TEXT' }],
      },
    },
  },
  {
    setBasicFilter: {
      filter: {
        range: { sheetId: 0 },
        criteria: { '0': { hiddenValues: ['x'] }, '3': { condition: { type: 'NOT_BLANK' } } },
      },
    },
  },
  { duplicateSheet: { sourceSheetId: 0, newSheetName: 'copy' } },
];
// Requests without a reply leave an empty object in their position.
const replies = [
  {},
  { addTable: { table: { tableId: 't1', name: 'Orders' } } },
  {},
  { duplicateSheet: { properties: { sheetId: 99, title: 'copy', index: 1 } } },
];
const response = { spreadsheetId: 'sheet-1', replies, commentUpdateState: 'NO_UPDATES_REQUESTED' };
// What Google answered for a batch holding one empty object, on a disposable spreadsheet.
const noRequestSet = {
  error: {
    code: 400,
    message: 'Invalid requests[0]: No request set.',
    status: 'INVALID_ARGUMENT',
  },
};

function fakeSheets(respond: () => Promise<{ data: Record<string, unknown> }>) {
  const calls: unknown[] = [];
  const batchUpdate = async (params: unknown) => {
    calls.push(params);
    return respond();
  };
  return { sheets: { spreadsheets: { batchUpdate } } as unknown as sheets_v4.Sheets, calls };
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

const sent = (request: StubRequest | undefined) => JSON.parse(String(request?.body));

describe('update_spreadsheet', () => {
  it('sends the whole batch in order without write control and returns every reply slot', async () => {
    const { sheets, calls } = fakeSheets(async () => ({ data: response }));
    const result = await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', requests }),
    );
    expect(calls).toStrictEqual([{ spreadsheetId: 'sheet-1', requestBody: { requests } }]);
    expect(schema.output.parse(result)).toStrictEqual({ content: response });
    expect(result.content?.['replies']).toStrictEqual(replies);
    expect(result).not.toHaveProperty('content.status');
  });

  it('forwards write control when supplied, an empty one included', async () => {
    for (const writeControl of [{ requiredRevisionId: 'rev-41' }, {}]) {
      const { sheets, calls } = fakeSheets(async () => ({ data: response }));
      const args = schema.input.parse({ spreadsheetId: 'sheet-1', requests, writeControl });
      expect(schema.output.parse(await handler(sheets, args))).toStrictEqual({
        content: response,
      });
      expect(calls).toStrictEqual([
        { spreadsheetId: 'sheet-1', requestBody: { requests, writeControl } },
      ]);
    }
  });

  it('projects exactly what Google returned, without inventing replies or a status', async () => {
    const { sheets } = fakeSheets(async () => ({ data: { spreadsheetId: 'sheet-1' } }));
    const result = await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', requests }),
    );
    expect(schema.output.parse(result)).toStrictEqual({ content: { spreadsheetId: 'sheet-1' } });
  });

  it('posts one batchUpdate whose body is the requests alone when write control is omitted', async () => {
    const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
      handler(sheets, schema.input.parse({ spreadsheetId: 'sheet-1', requests })),
    );
    expect(received.map(({ method, path }) => ({ method, path }))).toStrictEqual([
      { method: 'POST', path: '/v4/spreadsheets/sheet-1:batchUpdate' },
    ]);
    expect(sent(received[0])).toStrictEqual({ requests });
    expect(schema.output.parse(outcome)).toStrictEqual({ content: response });
  });

  it('posts one batchUpdate carrying write control beside the unchanged requests', async () => {
    const writeControl = { requiredRevisionId: 'rev-41' };
    const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
      handler(sheets, schema.input.parse({ spreadsheetId: 'sheet-1', requests, writeControl })),
    );
    expect(received.map(({ method, path }) => ({ method, path }))).toStrictEqual([
      { method: 'POST', path: '/v4/spreadsheets/sheet-1:batchUpdate' },
    ]);
    expect(sent(received[0])).toStrictEqual({ requests, writeControl });
    expect(schema.output.parse(outcome)).toStrictEqual({ content: response });
  });

  it('forwards typos and malformed items unchanged, leaving their rejection to Google', async () => {
    const malformed = [
      { insertDimension: { range: { sheetId: 0, dimension: 'ROWS', startIndx: 1 } } },
      { insertDimention: { range: { sheetId: 0 } } },
      { deleteSheet: { sheetId: 1 }, addSheet: {} },
      {},
    ];
    const args = schema.input.parse({ spreadsheetId: 'sheet-1', requests: malformed });
    expect(args.requests).toStrictEqual(malformed);
    const { outcome, received } = await overTheWire({ status: 400, body: noRequestSet }, (sheets) =>
      handler(sheets, args).then(
        () => undefined,
        (error: unknown) => error,
      ),
    );
    expect(received).toHaveLength(1);
    expect(sent(received[0])).toStrictEqual({ requests: malformed });
    expect(outcome).toBeInstanceOf(Error);
    expect((outcome as Error).message).toBe('Invalid requests[0]: No request set.');
  });

  it('requires spreadsheetId and requests, and rejects keys outside the MCP contract', () => {
    const valid = { spreadsheetId: 'sheet-1', requests };
    expect(schema.input.safeParse(valid).success).toBe(true);
    expect(schema.input.safeParse({ ...valid, requests: [] }).success).toBe(true);
    expect(schema.input.safeParse({ requests }).success).toBe(false);
    expect(schema.input.safeParse({ spreadsheetId: 'sheet-1' }).success).toBe(false);
    expect(schema.input.safeParse({ ...valid, requests: ['addSheet'] }).success).toBe(false);
    expect(schema.input.safeParse({ ...valid, requests: [[]] }).success).toBe(false);
    expect(schema.input.safeParse({ ...valid, writeControll: {} }).success).toBe(false);
    expect(schema.input.safeParse({ ...valid, includeSpreadsheetInResponse: true }).success).toBe(
      false,
    );
    expect(
      schema.input.safeParse({ ...valid, writeControl: { requiredRevisionID: 'rev-41' } }).success,
    ).toBe(false);
    expect(
      schema.input.safeParse({ ...valid, writeControl: { requiredRevisionId: 41 } }).success,
    ).toBe(false);
  });

  // The definition is exercised alone, through a registry that exists only
  // here; service.test.ts covers it in the served surface, beside the methods.
  describe('as a served definition', () => {
    const registry: Record<string, AnyOperation<sheets_v4.Sheets>> = { update_spreadsheet };

    it('lists the transcribed name, schemas, hints, and source', () => {
      const [definition, ...rest] = toolDefinitions(registry);
      expect(rest).toHaveLength(0);
      expect(definition).toMatchObject({
        name: 'update_spreadsheet',
        description: update_spreadsheet.description,
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: true,
        },
        _meta: {
          [SOURCE_META_KEY]:
            'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/update_spreadsheet',
        },
        inputSchema: {
          type: 'object',
          required: ['spreadsheetId', 'requests'],
          additionalProperties: false,
          properties: {
            spreadsheetId: { type: 'string' },
            requests: {
              type: 'array',
              items: {
                type: 'object',
                propertyNames: { type: 'string' },
                additionalProperties: {},
              },
            },
            writeControl: {
              type: 'object',
              properties: { requiredRevisionId: { type: 'string' } },
              additionalProperties: false,
            },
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
      const { properties } = definition?.inputSchema ?? {};
      expect(Object.keys(properties ?? {})).toStrictEqual([
        'spreadsheetId',
        'requests',
        'writeControl',
      ]);
      expect(definition?.inputSchema).not.toHaveProperty('properties.writeControl.required');
      // Google's served output schema requires no member, so neither does this one.
      expect(definition?.outputSchema).not.toHaveProperty('required');
      expect(schema.output.parse({})).toStrictEqual({});
      expect(definition?.outputSchema).not.toHaveProperty('properties.content.properties');
    });

    // The description is the reference page's, whole. Its length and digest pin
    // every character, so an edit fails here until the pin is re-transcribed
    // with it; the other checks say what the text is.
    it("carries the reference page's whole description, request list included", () => {
      const { description } = update_spreadsheet;
      expect(description).toHaveLength(20138);
      expect(createHash('sha256').update(description).digest('hex')).toBe(
        '1c36dd253140ba4b5780284ca1c52ef1ec411507cec2d6aaffe2f68e36517162',
      );
      expect(description.split('\n').slice(0, 7)).toStrictEqual([
        'Applies one or more updates to the spreadsheet.',
        '',
        'Corresponds to spreadsheets.batchUpdate in the REST API:',
        'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate',
        '',
        'The list of possible updates is:',
        '',
      ]);
      const kinds = [...description.matchAll(/^- `(\w+)`: .+\n {2}Schema:$/gm)].map(
        ([, kind]) => kind,
      );
      expect(kinds).toHaveLength(74);
      expect(new Set(kinds).size).toBe(74);
      expect(kinds.at(0)).toBe('updateSpreadsheetProperties');
      expect(kinds.at(-1)).toBe('deleteCommentReply');
    });

    it('dispatches a call and returns the ordered replies as structured content', async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
        callOperation(registry, sheets, 'update_spreadsheet', {
          spreadsheetId: 'sheet-1',
          requests,
          writeControl: { requiredRevisionId: 'rev-41' },
        }),
      );
      expect(outcome.isError).toBeUndefined();
      expect(outcome.structuredContent).toStrictEqual({ content: response });
      expect(sent(received[0])).toStrictEqual({
        requests,
        writeControl: { requiredRevisionId: 'rev-41' },
      });
    });

    it('refuses a misspelled wrapper key before any request is sent', async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
        callOperation(registry, sheets, 'update_spreadsheet', {
          spreadsheetId: 'sheet-1',
          requests,
          writeControll: { requiredRevisionId: 'rev-41' },
        }),
      );
      expect(outcome.isError).toBe(true);
      expect(JSON.stringify(outcome.content)).toContain('writeControll');
      expect(received).toHaveLength(0);
    });

    it("answers an upstream rejection with Google's message, after a single call", async () => {
      const { outcome, received } = await overTheWire(
        { status: 400, body: noRequestSet },
        (sheets) =>
          callOperation(registry, sheets, 'update_spreadsheet', {
            spreadsheetId: 'sheet-1',
            requests: [{}],
          }),
      );
      expect(outcome.isError).toBe(true);
      expect(outcome.content).toStrictEqual([
        { type: 'text', text: 'Error: Invalid requests[0]: No request set.' },
      ]);
      expect(received).toHaveLength(1);
    });
  });
});
