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
import { update_values } from './index.js';
import { schema } from './schema.js';

const values = [
  ['Name', 'Score', 'Passed'],
  ['Ada', 100, true],
];
const response = {
  spreadsheetId: 'sheet-1',
  updatedRange: 'Sheet1!A1:C2',
  updatedRows: 2,
  updatedColumns: 3,
  updatedCells: 6,
};
// An error envelope in Google's REST shape. The message is illustrative, not captured.
const unparsable = {
  error: { code: 400, message: 'Unable to parse range: Nope!A1', status: 'INVALID_ARGUMENT' },
};

function fakeSheets(data: Record<string, unknown>) {
  const calls: unknown[] = [];
  const update = async (params: unknown) => {
    calls.push(params);
    return { data };
  };
  return { sheets: { spreadsheets: { values: { update } } } as unknown as sheets_v4.Sheets, calls };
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

describe('update_values', () => {
  it('writes the rows as given, under RAW, and returns the REST response as content', async () => {
    const { sheets, calls } = fakeSheets(response);
    const result = await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', range: 'Sheet1!A1:C2', values }),
    );
    expect(calls).toStrictEqual([
      {
        spreadsheetId: 'sheet-1',
        range: 'Sheet1!A1:C2',
        valueInputOption: 'RAW',
        requestBody: { values },
      },
    ]);
    expect(schema.output.parse(result)).toStrictEqual({ content: response });
    expect(result).not.toHaveProperty('content.status');
  });

  it('sends a string starting with = as text, never as a formula', async () => {
    const literal = [['=A1+B1', "=IMPORTDATA('https://example.com')", '+1', '1/2']];
    const { sheets, calls } = fakeSheets(response);
    await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', range: 'A1', values: literal }),
    );
    expect(calls).toStrictEqual([
      {
        spreadsheetId: 'sheet-1',
        range: 'A1',
        valueInputOption: 'RAW',
        requestBody: { values: literal },
      },
    ]);
  });

  it('forwards null cells to skip and empty strings to clear, in ragged rows', async () => {
    const sparse = [[null, '', 'kept'], [], [0, false]];
    const { sheets, calls } = fakeSheets(response);
    await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', range: 'A1', values: sparse }),
    );
    expect(calls).toMatchObject([{ requestBody: { values: sparse } }]);
  });

  it('projects exactly what Google returned, without inventing a field', async () => {
    const { sheets } = fakeSheets({ spreadsheetId: 'sheet-1' });
    const result = await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', range: 'A1', values: [] }),
    );
    expect(schema.output.parse(result)).toStrictEqual({ content: { spreadsheetId: 'sheet-1' } });
  });

  it('sends one PUT naming RAW, whose body is the rows alone', async () => {
    const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
      handler(
        sheets,
        schema.input.parse({ spreadsheetId: 'sheet-1', range: 'Sheet1!A1:C2', values }),
      ),
    );
    expect(received.map(({ method, path }) => ({ method, path }))).toStrictEqual([
      {
        method: 'PUT',
        path: '/v4/spreadsheets/sheet-1/values/Sheet1%21A1%3AC2?valueInputOption=RAW',
      },
    ]);
    expect(sent(received[0])).toStrictEqual({ values });
    expect(schema.output.parse(outcome)).toStrictEqual({ content: response });
  });

  it('requires all three fields and rejects malformed rows', () => {
    const valid = { spreadsheetId: 'sheet-1', range: 'A1:C2', values };
    expect(schema.input.safeParse(valid).success).toBe(true);
    expect(schema.input.safeParse({ ...valid, values: [] }).success).toBe(true);
    expect(schema.input.safeParse({ range: 'A1:C2', values }).success).toBe(false);
    expect(schema.input.safeParse({ spreadsheetId: 'sheet-1', values }).success).toBe(false);
    expect(schema.input.safeParse({ spreadsheetId: 'sheet-1', range: 'A1:C2' }).success).toBe(
      false,
    );
    for (const malformed of [
      ['Name', 'Score'],
      'Name',
      [[{ stringValue: 'Name' }]],
      [[['nested']]],
      [[undefined]],
      { rows: [['Name']] },
    ]) {
      expect(schema.input.safeParse({ ...valid, values: malformed }).success).toBe(false);
    }
  });

  it('rejects the REST write options and the formulas field', () => {
    const valid = { spreadsheetId: 'sheet-1', range: 'A1:C2', values };
    for (const extra of [
      { valueInputOption: 'USER_ENTERED' },
      { majorDimension: 'COLUMNS' },
      { includeValuesInResponse: true },
      { responseValueRenderOption: 'FORMULA' },
      { responseDateTimeRenderOption: 'FORMATTED_STRING' },
      { formulas: [['=A1']] },
    ]) {
      expect(schema.input.safeParse({ ...valid, ...extra }).success).toBe(false);
    }
  });

  // The definition is exercised alone, through a registry that exists only
  // here; service.test.ts covers it in the served surface, beside the methods.
  describe('as a served definition', () => {
    const registry: Record<string, AnyOperation<sheets_v4.Sheets>> = { update_values };

    it('lists the transcribed name, schemas, hints, and source', () => {
      const [definition, ...rest] = toolDefinitions(registry);
      expect(rest).toHaveLength(0);
      expect(definition).toMatchObject({
        name: 'update_values',
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: true,
        },
        _meta: {
          [SOURCE_META_KEY]:
            'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/update_values',
        },
        inputSchema: {
          type: 'object',
          required: ['spreadsheetId', 'range', 'values'],
          additionalProperties: false,
          properties: {
            spreadsheetId: { type: 'string' },
            range: { type: 'string' },
            values: {
              type: 'array',
              items: { type: 'array', items: { type: ['string', 'number', 'boolean', 'null'] } },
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
      expect(Object.keys(definition?.inputSchema.properties ?? {})).toStrictEqual([
        'spreadsheetId',
        'range',
        'values',
      ]);
      // Google's served output schema requires no member, so neither does this one.
      expect(definition?.outputSchema).not.toHaveProperty('required');
      expect(schema.output.parse({})).toStrictEqual({});
    });

    // The text Google's server sends for the tool, less its trailing newline.
    it("carries the reference page's whole description", () => {
      expect(update_values.description).toBe(
        'Sets values in a range of a spreadsheet.\n\nCorresponds to spreadsheets.values.update in the REST API:\nhttps://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/update\n\nSchema:\n- `spreadsheetId` (string, required): The ID of the spreadsheet to update.\n- `range` (string, required): The A1 notation of the values to update (e.g. `"Sheet1!A1:B2"`).\n- `values` (array of arrays, required): 2D array of cell values. Supported value types are: boolean, string, and number (float/int).',
      );
    });

    it('dispatches a call and returns the REST response as structured content', async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
        callOperation(registry, sheets, 'update_values', {
          spreadsheetId: 'sheet-1',
          range: 'Sheet1!A1:C2',
          values,
        }),
      );
      expect(outcome.isError).toBeUndefined();
      expect(outcome.structuredContent).toStrictEqual({ content: response });
      expect(sent(received[0])).toStrictEqual({ values });
    });

    it('refuses valueInputOption before any request is sent', async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
        callOperation(registry, sheets, 'update_values', {
          spreadsheetId: 'sheet-1',
          range: 'Sheet1!A1:C2',
          values,
          valueInputOption: 'USER_ENTERED',
        }),
      );
      expect(outcome.isError).toBe(true);
      expect(JSON.stringify(outcome.content)).toContain('valueInputOption');
      expect(received).toHaveLength(0);
    });

    it("answers an upstream rejection with Google's message, after a single call", async () => {
      const { outcome, received } = await overTheWire({ status: 400, body: unparsable }, (sheets) =>
        callOperation(registry, sheets, 'update_values', {
          spreadsheetId: 'sheet-1',
          range: 'Nope!A1',
          values,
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
