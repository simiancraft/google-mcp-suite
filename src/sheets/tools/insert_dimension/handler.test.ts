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
import { insert_dimension } from './index.js';
import { schema } from './schema.js';

const rows = {
  spreadsheetId: 'sheet-1',
  sheetId: 7,
  dimension: 'ROWS',
  startIndex: 2,
  endIndex: 4,
};
// An insert has an empty reply, so the batchUpdate response holds one empty object.
const response = { spreadsheetId: 'sheet-1', replies: [{}] };
// An error envelope in Google's REST shape. The message is illustrative, not captured.
const noSuchSheet = {
  error: {
    code: 400,
    message: 'Invalid requests[0].insertDimension: No grid with id: 99',
    status: 'INVALID_ARGUMENT',
  },
};

function fakeSheets(data: Record<string, unknown>) {
  const calls: unknown[] = [];
  const batchUpdate = async (params: unknown) => {
    calls.push(params);
    return { data };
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

describe('insert_dimension', () => {
  it('nests the four coordinates as the request range and returns the response as content', async () => {
    const { sheets, calls } = fakeSheets(response);
    const result = await handler(sheets, schema.input.parse(rows));
    expect(calls).toStrictEqual([
      {
        spreadsheetId: 'sheet-1',
        requestBody: {
          requests: [
            {
              insertDimension: {
                range: { sheetId: 7, dimension: 'ROWS', startIndex: 2, endIndex: 4 },
              },
            },
          ],
        },
      },
    ]);
    expect(schema.output.parse(result)).toStrictEqual({ content: response });
    expect(result).not.toHaveProperty('content.status');
  });

  it('inserts one column at the first index of sheet 0', async () => {
    const { sheets, calls } = fakeSheets(response);
    await handler(
      sheets,
      schema.input.parse({
        spreadsheetId: 'sheet-1',
        sheetId: 0,
        dimension: 'COLUMNS',
        startIndex: 0,
        endIndex: 1,
      }),
    );
    expect(calls).toStrictEqual([
      {
        spreadsheetId: 'sheet-1',
        requestBody: {
          requests: [
            {
              insertDimension: {
                range: { sheetId: 0, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 },
              },
            },
          ],
        },
      },
    ]);
  });

  it('forwards inheritFromBefore beside the range, true or false', async () => {
    for (const inheritFromBefore of [true, false]) {
      const { sheets, calls } = fakeSheets(response);
      await handler(sheets, schema.input.parse({ ...rows, inheritFromBefore }));
      expect(calls).toStrictEqual([
        {
          spreadsheetId: 'sheet-1',
          requestBody: {
            requests: [
              {
                insertDimension: {
                  range: { sheetId: 7, dimension: 'ROWS', startIndex: 2, endIndex: 4 },
                  inheritFromBefore,
                },
              },
            ],
          },
        },
      ]);
    }
  });

  it('refuses an empty or reversed span before any call', async () => {
    const { sheets, calls } = fakeSheets(response);
    for (const endIndex of [2, 1, 0]) {
      await expect(handler(sheets, schema.input.parse({ ...rows, endIndex }))).rejects.toThrow(
        'endIndex must be greater than startIndex',
      );
    }
    expect(calls).toHaveLength(0);
  });

  it('refuses inheritFromBefore at the first index, and allows false there', async () => {
    const first = { ...rows, startIndex: 0, endIndex: 1 };
    const { sheets, calls } = fakeSheets(response);
    await expect(
      handler(sheets, schema.input.parse({ ...first, inheritFromBefore: true })),
    ).rejects.toThrow('inheritFromBefore cannot be true when startIndex is 0');
    expect(calls).toHaveLength(0);
    await handler(sheets, schema.input.parse({ ...first, inheritFromBefore: false }));
    await handler(
      sheets,
      schema.input.parse({ ...first, startIndex: 1, endIndex: 2, inheritFromBefore: true }),
    );
    expect(calls).toHaveLength(2);
  });

  it('projects exactly what Google returned, without inventing a field', async () => {
    const { sheets } = fakeSheets({});
    const result = await handler(sheets, schema.input.parse(rows));
    expect(schema.output.parse(result)).toStrictEqual({ content: {} });
  });

  it('sends one POST to batchUpdate whose body is the single request', async () => {
    const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
      handler(sheets, schema.input.parse({ ...rows, inheritFromBefore: true })),
    );
    expect(received.map(({ method, path }) => ({ method, path }))).toStrictEqual([
      { method: 'POST', path: '/v4/spreadsheets/sheet-1:batchUpdate' },
    ]);
    expect(sent(received[0])).toStrictEqual({
      requests: [
        {
          insertDimension: {
            range: { sheetId: 7, dimension: 'ROWS', startIndex: 2, endIndex: 4 },
            inheritFromBefore: true,
          },
        },
      ],
    });
    expect(schema.output.parse(outcome)).toStrictEqual({ content: response });
  });

  it('requires the ID and all four coordinates, each in its documented domain', () => {
    expect(schema.input.safeParse(rows).success).toBe(true);
    expect(schema.input.safeParse({ ...rows, dimension: 'COLUMNS' }).success).toBe(true);
    for (const key of ['spreadsheetId', 'sheetId', 'dimension', 'startIndex', 'endIndex']) {
      const { [key as keyof typeof rows]: _dropped, ...rest } = rows;
      expect(schema.input.safeParse(rest).success).toBe(false);
    }
    for (const malformed of [
      { dimension: 'DIMENSION_UNSPECIFIED' },
      { dimension: 'rows' },
      { startIndex: -1 },
      { endIndex: -1 },
      { startIndex: 1.5 },
      { endIndex: '4' },
      { sheetId: '7' },
      { sheetId: 7.5 },
      { inheritFromBefore: 'true' },
    ]) {
      expect(schema.input.safeParse({ ...rows, ...malformed }).success).toBe(false);
    }
  });

  it('rejects the range object the REST method takes, and any other key', () => {
    const range = { sheetId: 7, dimension: 'ROWS', startIndex: 2, endIndex: 4 };
    expect(schema.input.safeParse({ spreadsheetId: 'sheet-1', range }).success).toBe(false);
    expect(schema.input.safeParse({ ...rows, range }).success).toBe(false);
    expect(schema.input.safeParse({ ...rows, writeControl: {} }).success).toBe(false);
  });

  // The definition is exercised alone, through a registry that exists only
  // here; service.test.ts covers it in the served surface, beside the methods.
  describe('as a served definition', () => {
    const registry: Record<string, AnyOperation<sheets_v4.Sheets>> = { insert_dimension };

    it('lists the transcribed name, schemas, hints, and source', () => {
      const [definition, ...rest] = toolDefinitions(registry);
      expect(rest).toHaveLength(0);
      expect(definition).toMatchObject({
        name: 'insert_dimension',
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: true,
        },
        _meta: {
          [SOURCE_META_KEY]:
            'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/insert_dimension',
        },
        inputSchema: {
          type: 'object',
          required: ['spreadsheetId', 'sheetId', 'dimension', 'startIndex', 'endIndex'],
          additionalProperties: false,
          properties: {
            spreadsheetId: { type: 'string' },
            sheetId: { type: 'integer' },
            dimension: { type: 'string', enum: ['ROWS', 'COLUMNS'] },
            startIndex: { type: 'integer', minimum: 0 },
            endIndex: { type: 'integer', minimum: 0 },
            inheritFromBefore: { type: 'boolean' },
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
        'sheetId',
        'dimension',
        'startIndex',
        'endIndex',
        'inheritFromBefore',
      ]);
      // Google's served output schema requires no member, so neither does this one.
      expect(definition?.outputSchema).not.toHaveProperty('required');
      expect(schema.output.parse({})).toStrictEqual({});
    });

    // The text Google's server sends for the tool, less its trailing newline.
    it("carries the reference page's whole description", () => {
      expect(insert_dimension.description).toBe(
        'Inserts rows or columns in a sheet at a particular index.\n\nCorresponds to an InsertDimensionRequest in the spreadsheets.batchUpdate REST API:\nhttps://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/request\n\nSchema:\n- `spreadsheetId` (string, required): The ID of the spreadsheet to update.\n- `sheetId` (integer, required): The ID of the sheet to insert into.\n- `dimension` (string, required): `"ROWS"` or `"COLUMNS"`.\n- `startIndex` (integer, required): The 0-based start index of the insertion (inclusive).\n- `endIndex` (integer, required): The 0-based end index of the insertion (exclusive).\n- `inheritFromBefore` (boolean, optional): Whether dimension properties should be extended from the dimensions before (`true`) or after (`false`).',
      );
    });

    it('dispatches a call and returns the batchUpdate response as structured content', async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
        callOperation(registry, sheets, 'insert_dimension', rows),
      );
      expect(outcome.isError).toBeUndefined();
      expect(outcome.structuredContent).toStrictEqual({ content: response });
      expect(sent(received[0])).toStrictEqual({
        requests: [
          {
            insertDimension: {
              range: { sheetId: 7, dimension: 'ROWS', startIndex: 2, endIndex: 4 },
            },
          },
        ],
      });
    });

    it('refuses the former range argument before any request is sent', async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
        callOperation(registry, sheets, 'insert_dimension', {
          spreadsheetId: 'sheet-1',
          range: { sheetId: 7, dimension: 'ROWS', startIndex: 2, endIndex: 4 },
        }),
      );
      expect(outcome.isError).toBe(true);
      expect(JSON.stringify(outcome.content)).toContain('range');
      expect(received).toHaveLength(0);
    });

    it('answers an empty span with the refusal, before any request is sent', async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
        callOperation(registry, sheets, 'insert_dimension', { ...rows, endIndex: 2 }),
      );
      expect(outcome.isError).toBe(true);
      expect(JSON.stringify(outcome.content)).toContain('endIndex must be greater than startIndex');
      expect(received).toHaveLength(0);
    });

    it("answers an upstream rejection with Google's message, after a single call", async () => {
      const { outcome, received } = await overTheWire(
        { status: 400, body: noSuchSheet },
        (sheets) => callOperation(registry, sheets, 'insert_dimension', { ...rows, sheetId: 99 }),
      );
      expect(outcome.isError).toBe(true);
      expect(outcome.content).toStrictEqual([
        { type: 'text', text: 'Error: Invalid requests[0].insertDimension: No grid with id: 99' },
      ]);
      expect(received).toHaveLength(1);
    });
  });
});
