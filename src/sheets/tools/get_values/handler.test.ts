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
import { get_values } from './index.js';
import { schema } from './schema.js';

const grid = [
  ['Name', 'Score'],
  ['Ada', '100'],
];
// What spreadsheets.values.get answers: the page's two fields plus the major
// dimension the tool's output does not carry.
const response = { range: 'Sheet1!A1:B2', majorDimension: 'ROWS', values: grid };
// An error envelope in Google's REST shape. The message is illustrative, not captured.
const unparsable = {
  error: { code: 400, message: 'Unable to parse range: Nope!A1', status: 'INVALID_ARGUMENT' },
};

function fakeSheets(data: sheets_v4.Schema$ValueRange) {
  const calls: unknown[] = [];
  const get = async (params: unknown) => {
    calls.push(params);
    return { data };
  };
  return { sheets: { spreadsheets: { values: { get } } } as unknown as sheets_v4.Sheets, calls };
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

describe('get_values', () => {
  it('reads the range with no option and returns the range and its rows', async () => {
    const { sheets, calls } = fakeSheets(response);
    const result = await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', range: 'Sheet1!A1:B2' }),
    );
    expect(calls).toStrictEqual([{ spreadsheetId: 'sheet-1', range: 'Sheet1!A1:B2' }]);
    expect(result).toStrictEqual({ range: 'Sheet1!A1:B2', values: grid });
    expect(schema.output.parse(result)).toStrictEqual({ range: 'Sheet1!A1:B2', values: grid });
  });

  it('returns no values for an empty range, as REST omits them', async () => {
    const { sheets } = fakeSheets({ range: 'Sheet1!C1', majorDimension: 'ROWS' });
    const result = await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', range: 'C1' }),
    );
    expect(result.values).toBeUndefined();
    expect(result).toEqual({ range: 'Sheet1!C1' });
    expect(schema.output.parse(result)).toEqual({ range: 'Sheet1!C1' });
  });

  it('keeps ragged rows and every scalar kind a cell can hold', async () => {
    const ragged = [['a', 1, true], [], [null, 'b']];
    const { sheets } = fakeSheets({ range: 'Sheet1!A1:C3', values: ragged });
    const result = await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', range: 'A1:C3' }),
    );
    expect(schema.output.parse(result)).toStrictEqual({ range: 'Sheet1!A1:C3', values: ragged });
  });

  it('sends one GET for the range, with no query parameter', async () => {
    const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
      handler(sheets, schema.input.parse({ spreadsheetId: 'sheet-1', range: 'Sheet1!A1:B2' })),
    );
    expect(received.map(({ method, path }) => ({ method, path }))).toStrictEqual([
      { method: 'GET', path: '/v4/spreadsheets/sheet-1/values/Sheet1%21A1%3AB2' },
    ]);
    expect(schema.output.parse(outcome)).toStrictEqual({ range: 'Sheet1!A1:B2', values: grid });
  });

  it('requires spreadsheetId and range, and rejects the REST read options', () => {
    const valid = { spreadsheetId: 'sheet-1', range: 'A1:B2' };
    expect(schema.input.safeParse(valid).success).toBe(true);
    expect(schema.input.safeParse({ range: 'A1:B2' }).success).toBe(false);
    expect(schema.input.safeParse({ spreadsheetId: 'sheet-1' }).success).toBe(false);
    expect(schema.input.safeParse({ ...valid, range: ['A1:B2'] }).success).toBe(false);
    expect(schema.input.safeParse({ ...valid, ranges: ['A1:B2'] }).success).toBe(false);
    for (const option of [
      { majorDimension: 'COLUMNS' },
      { valueRenderOption: 'UNFORMATTED_VALUE' },
      { dateTimeRenderOption: 'FORMATTED_STRING' },
    ]) {
      expect(schema.input.safeParse({ ...valid, ...option }).success).toBe(false);
    }
  });

  // The definition is exercised alone, through a registry that exists only
  // here; service.test.ts covers it in the served surface, beside the methods.
  describe('as a served definition', () => {
    const registry: Record<string, AnyOperation<sheets_v4.Sheets>> = { get_values };

    it('lists the transcribed name, schemas, hints, and source', () => {
      const [definition, ...rest] = toolDefinitions(registry);
      expect(rest).toHaveLength(0);
      expect(definition).toMatchObject({
        name: 'get_values',
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        },
        _meta: {
          [SOURCE_META_KEY]:
            'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/get_values',
        },
        inputSchema: {
          type: 'object',
          required: ['spreadsheetId', 'range'],
          additionalProperties: false,
          properties: { spreadsheetId: { type: 'string' }, range: { type: 'string' } },
        },
        outputSchema: {
          type: 'object',
          properties: {
            range: { type: 'string' },
            values: {
              type: 'array',
              items: { type: 'array', items: { type: ['string', 'number', 'boolean', 'null'] } },
            },
          },
        },
      });
      expect(Object.keys(definition?.inputSchema.properties ?? {})).toStrictEqual([
        'spreadsheetId',
        'range',
      ]);
      // Google's served output schema requires no member, so neither does this one.
      expect(definition?.outputSchema).not.toHaveProperty('required');
      expect(definition?.outputSchema).not.toHaveProperty('properties.majorDimension');
    });

    // The text Google's server sends for the tool, less its trailing newline.
    it("carries the reference page's whole description", () => {
      expect(get_values.description).toBe(
        'Returns a range of values from a spreadsheet.\n\nCorresponds to spreadsheets.values.get in the REST API:\nhttps://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/get\n\nSchema:\n- `spreadsheetId` (string, required): The ID of the spreadsheet to retrieve data from.\n- `range` (string, required): The A1 notation or R1C1 notation of the range to retrieve values from (e.g. `"Sheet1!A1:B10"`).',
      );
    });

    it('dispatches a call and returns the range and rows as structured content', async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
        callOperation(registry, sheets, 'get_values', {
          spreadsheetId: 'sheet-1',
          range: 'Sheet1!A1:B2',
        }),
      );
      expect(outcome.isError).toBeUndefined();
      expect(outcome.structuredContent).toStrictEqual({ range: 'Sheet1!A1:B2', values: grid });
      expect(received).toHaveLength(1);
    });

    it('refuses a REST read option before any request is sent', async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
        callOperation(registry, sheets, 'get_values', {
          spreadsheetId: 'sheet-1',
          range: 'Sheet1!A1:B2',
          majorDimension: 'COLUMNS',
        }),
      );
      expect(outcome.isError).toBe(true);
      expect(JSON.stringify(outcome.content)).toContain('majorDimension');
      expect(received).toHaveLength(0);
    });

    it("answers an upstream rejection with Google's message, after a single call", async () => {
      const { outcome, received } = await overTheWire({ status: 400, body: unparsable }, (sheets) =>
        callOperation(registry, sheets, 'get_values', {
          spreadsheetId: 'sheet-1',
          range: 'Nope!A1',
        }),
      );
      expect(outcome.isError).toBe(true);
      expect(outcome.content).toStrictEqual([
        { type: 'text', text: 'Error: Unable to parse range: Nope!A1' },
      ]);
      expect(received).toHaveLength(1);
    });
  });
});
