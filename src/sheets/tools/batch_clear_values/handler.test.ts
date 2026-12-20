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
import { batch_clear_values } from './index.js';
import { schema } from './schema.js';

const ranges = ['Sheet1!A1:B10', 'Sheet2!C:C'];
// What spreadsheets.values.batchClear answers: each cleared range, an
// unbounded one reported at its actual extent.
const response = { spreadsheetId: 'sheet-1', clearedRanges: ['Sheet1!A1:B10', 'Sheet2!C1:C1000'] };
// An error envelope in Google's REST shape. The message is illustrative, not captured.
const unparsable = {
  error: { code: 400, message: 'Unable to parse range: Nope!A1', status: 'INVALID_ARGUMENT' },
};

function fakeSheets(data: Record<string, unknown>) {
  const calls: unknown[] = [];
  const batchClear = async (params: unknown) => {
    calls.push(params);
    return { data };
  };
  return {
    sheets: { spreadsheets: { values: { batchClear } } } as unknown as sheets_v4.Sheets,
    calls,
  };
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

describe('batch_clear_values', () => {
  it('clears every range in one call and returns the REST response as content', async () => {
    const { sheets, calls } = fakeSheets(response);
    const result = await handler(sheets, schema.input.parse({ spreadsheetId: 'sheet-1', ranges }));
    expect(calls).toStrictEqual([{ spreadsheetId: 'sheet-1', requestBody: { ranges } }]);
    expect(schema.output.parse(result)).toStrictEqual({ content: response });
    expect(result).not.toHaveProperty('content.status');
    expect(result).not.toHaveProperty('clearedRanges');
  });

  it('keeps the ranges in the order given, a repeated one included', async () => {
    const repeated = ['B2', 'A1', 'B2'];
    const { sheets, calls } = fakeSheets(response);
    await handler(sheets, schema.input.parse({ spreadsheetId: 'sheet-1', ranges: repeated }));
    expect(calls).toStrictEqual([{ spreadsheetId: 'sheet-1', requestBody: { ranges: repeated } }]);
  });

  it('projects exactly what Google returned, without inventing a field', async () => {
    const { sheets } = fakeSheets({ spreadsheetId: 'sheet-1' });
    const result = await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', ranges: [] }),
    );
    expect(schema.output.parse(result)).toStrictEqual({ content: { spreadsheetId: 'sheet-1' } });
  });

  it('sends one POST whose body is the ranges alone', async () => {
    const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
      handler(sheets, schema.input.parse({ spreadsheetId: 'sheet-1', ranges })),
    );
    expect(received.map(({ method, path }) => ({ method, path }))).toStrictEqual([
      { method: 'POST', path: '/v4/spreadsheets/sheet-1/values:batchClear' },
    ]);
    expect(sent(received[0])).toStrictEqual({ ranges });
    expect(schema.output.parse(outcome)).toStrictEqual({ content: response });
  });

  it('requires both fields and rejects malformed ranges', () => {
    const valid = { spreadsheetId: 'sheet-1', ranges };
    expect(schema.input.safeParse(valid).success).toBe(true);
    expect(schema.input.safeParse({ ...valid, ranges: [] }).success).toBe(true);
    expect(schema.input.safeParse({ ranges }).success).toBe(false);
    expect(schema.input.safeParse({ spreadsheetId: 'sheet-1' }).success).toBe(false);
    for (const malformed of ['Sheet1!A1:B10', [1], [['A1']], [null], { range: 'A1' }]) {
      expect(schema.input.safeParse({ ...valid, ranges: malformed }).success).toBe(false);
    }
  });

  it('rejects the single-range and data-filter spellings', () => {
    const valid = { spreadsheetId: 'sheet-1', ranges };
    for (const extra of [{ range: 'A1' }, { dataFilters: [{ a1Range: 'A1' }] }]) {
      expect(schema.input.safeParse({ ...valid, ...extra }).success).toBe(false);
    }
  });

  // The definition is exercised alone, through a registry that exists only
  // here; service.test.ts covers it in the served surface, beside the methods.
  describe('as a served definition', () => {
    const registry: Record<string, AnyOperation<sheets_v4.Sheets>> = { batch_clear_values };

    it('lists the transcribed name, schemas, hints, and source', () => {
      const [definition, ...rest] = toolDefinitions(registry);
      expect(rest).toHaveLength(0);
      expect(definition).toMatchObject({
        name: 'batch_clear_values',
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: true,
        },
        _meta: {
          [SOURCE_META_KEY]:
            'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/batch_clear_values',
        },
        inputSchema: {
          type: 'object',
          required: ['spreadsheetId', 'ranges'],
          additionalProperties: false,
          properties: {
            spreadsheetId: { type: 'string' },
            ranges: { type: 'array', items: { type: 'string' } },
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
        'ranges',
      ]);
      // Google's served input schema sets no minimum on ranges, so neither does this one.
      expect(definition?.inputSchema.properties).not.toHaveProperty('ranges.minItems');
      // Google's served output schema requires no member, so neither does this one.
      expect(definition?.outputSchema).not.toHaveProperty('required');
      expect(schema.output.parse({})).toStrictEqual({});
    });

    // The text Google's server sends for the tool, less its trailing newline.
    it("carries the reference page's whole description", () => {
      expect(batch_clear_values.description).toBe(
        'Clears one or more ranges of values from a spreadsheet.\n\nCorresponds to spreadsheets.values.batchClear in the REST API:\nhttps://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchClear\n\nSchema:\n- `spreadsheetId` (string, required): The ID of the spreadsheet to update.\n- `ranges` (array of strings, required): The ranges to clear, in A1 notation or R1C1 notation (e.g. `["Sheet1!A1:B10", "Sheet1!D1:E10"]`).',
      );
    });

    it('dispatches a call and returns the REST response as structured content', async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
        callOperation(registry, sheets, 'batch_clear_values', { spreadsheetId: 'sheet-1', ranges }),
      );
      expect(outcome.isError).toBeUndefined();
      expect(outcome.structuredContent).toStrictEqual({ content: response });
      expect(sent(received[0])).toStrictEqual({ ranges });
    });

    it('refuses an unknown argument before any request is sent', async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
        callOperation(registry, sheets, 'batch_clear_values', {
          spreadsheetId: 'sheet-1',
          ranges,
          dataFilters: [{ a1Range: 'A1' }],
        }),
      );
      expect(outcome.isError).toBe(true);
      expect(JSON.stringify(outcome.content)).toContain('dataFilters');
      expect(received).toHaveLength(0);
    });

    it("answers an upstream rejection with Google's message, after a single call", async () => {
      const { outcome, received } = await overTheWire({ status: 400, body: unparsable }, (sheets) =>
        callOperation(registry, sheets, 'batch_clear_values', {
          spreadsheetId: 'sheet-1',
          ranges: ['Nope!A1'],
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
