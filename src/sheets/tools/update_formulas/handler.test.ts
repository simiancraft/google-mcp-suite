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
import { update_formulas } from './index.js';
import { schema } from './schema.js';

const formulas = [['=A1+B1'], ['=A2+B2']];
const response = {
  spreadsheetId: 'sheet-1',
  updatedRange: 'Sheet1!C1:C2',
  updatedRows: 2,
  updatedColumns: 1,
  updatedCells: 2,
};
// An error envelope in Google's REST shape. The message is illustrative, not captured.
const unparsable = {
  error: { code: 400, message: 'Unable to parse range: Nope!C1', status: 'INVALID_ARGUMENT' },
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

describe('update_formulas', () => {
  it('writes the formulas under USER_ENTERED and returns the REST response as content', async () => {
    const { sheets, calls } = fakeSheets(response);
    const result = await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', range: 'Sheet1!C1:C2', formulas }),
    );
    expect(calls).toStrictEqual([
      {
        spreadsheetId: 'sheet-1',
        range: 'Sheet1!C1:C2',
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: formulas },
      },
    ]);
    expect(schema.output.parse(result)).toStrictEqual({ content: response });
    expect(result).not.toHaveProperty('content.status');
  });

  it('forwards null cells to skip and empty strings to clear, in ragged rows', async () => {
    const sparse = [[null, '', '=SUM(A1:A9)'], [], ['=TODAY()']];
    const { sheets, calls } = fakeSheets(response);
    await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', range: 'C1', formulas: sparse }),
    );
    expect(calls).toMatchObject([
      { valueInputOption: 'USER_ENTERED', requestBody: { values: sparse } },
    ]);
  });

  it('projects exactly what Google returned, without inventing a field', async () => {
    const { sheets } = fakeSheets({ spreadsheetId: 'sheet-1' });
    const result = await handler(
      sheets,
      schema.input.parse({ spreadsheetId: 'sheet-1', range: 'C1', formulas: [] }),
    );
    expect(schema.output.parse(result)).toStrictEqual({ content: { spreadsheetId: 'sheet-1' } });
  });

  it('sends one PUT naming USER_ENTERED, whose body carries the formulas as values', async () => {
    const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
      handler(
        sheets,
        schema.input.parse({ spreadsheetId: 'sheet-1', range: 'Sheet1!C1:C2', formulas }),
      ),
    );
    expect(received.map(({ method, path }) => ({ method, path }))).toStrictEqual([
      {
        method: 'PUT',
        path: '/v4/spreadsheets/sheet-1/values/Sheet1%21C1%3AC2?valueInputOption=USER_ENTERED',
      },
    ]);
    expect(sent(received[0])).toStrictEqual({ values: formulas });
    expect(schema.output.parse(outcome)).toStrictEqual({ content: response });
  });

  it('accepts a formula, an empty string, or null in a cell, and nothing else', () => {
    const valid = { spreadsheetId: 'sheet-1', range: 'C1:C2', formulas };
    const withCell = (cell: unknown) => schema.input.safeParse({ ...valid, formulas: [[cell]] });
    for (const cell of ['=A1+B1', '=', '=IF(A1>0,\n  "yes",\n  "no")', '', null]) {
      expect(withCell(cell).success).toBe(true);
    }
    for (const cell of ['A1+B1', 'hello', ' =A1', '+A1', '100', 100, true, {}, ['=A1']]) {
      expect(withCell(cell).success).toBe(false);
    }
    const refused = withCell('hello');
    expect(refused.error?.issues.map(({ path }) => path)).toStrictEqual([['formulas', 0, 0]]);
    expect(JSON.stringify(refused.error?.issues)).toContain(
      'Expected a formula string starting with =.',
    );
  });

  it('requires all three fields and rejects malformed rows and the REST write options', () => {
    const valid = { spreadsheetId: 'sheet-1', range: 'C1:C2', formulas };
    expect(schema.input.safeParse(valid).success).toBe(true);
    expect(schema.input.safeParse({ ...valid, formulas: [] }).success).toBe(true);
    expect(schema.input.safeParse({ range: 'C1:C2', formulas }).success).toBe(false);
    expect(schema.input.safeParse({ spreadsheetId: 'sheet-1', formulas }).success).toBe(false);
    expect(schema.input.safeParse({ spreadsheetId: 'sheet-1', range: 'C1:C2' }).success).toBe(
      false,
    );
    expect(schema.input.safeParse({ ...valid, formulas: ['=A1+B1'] }).success).toBe(false);
    expect(schema.input.safeParse({ ...valid, formulas: '=A1+B1' }).success).toBe(false);
    for (const extra of [
      { values: [['=A1+B1']] },
      { valueInputOption: 'RAW' },
      { majorDimension: 'COLUMNS' },
      { includeValuesInResponse: true },
    ]) {
      expect(schema.input.safeParse({ ...valid, ...extra }).success).toBe(false);
    }
  });

  // The definition is exercised alone, through a registry that exists only
  // here; service.test.ts covers it in the served surface, beside the methods.
  describe('as a served definition', () => {
    const registry: Record<string, AnyOperation<sheets_v4.Sheets>> = { update_formulas };

    it('lists the transcribed name, schemas, hints, and source', () => {
      const [definition, ...rest] = toolDefinitions(registry);
      expect(rest).toHaveLength(0);
      expect(definition).toMatchObject({
        name: 'update_formulas',
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: true,
        },
        _meta: {
          [SOURCE_META_KEY]:
            'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/update_formulas',
        },
        inputSchema: {
          type: 'object',
          required: ['spreadsheetId', 'range', 'formulas'],
          additionalProperties: false,
          properties: {
            spreadsheetId: { type: 'string' },
            range: { type: 'string' },
            formulas: {
              type: 'array',
              items: {
                type: 'array',
                items: {
                  anyOf: [
                    { type: 'string', pattern: '^=' },
                    { type: 'string', const: '' },
                    { type: 'null' },
                  ],
                },
              },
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
        'formulas',
      ]);
      // Google's served output schema requires no member, so neither does this one.
      expect(definition?.outputSchema).not.toHaveProperty('required');
      expect(schema.output.parse({})).toStrictEqual({});
    });

    // The text Google's server sends for the tool, less its trailing newline.
    it("carries the reference page's whole description", () => {
      expect(update_formulas.description).toBe(
        'Sets formulas in a range of a spreadsheet.\n\nCorresponds to spreadsheets.values.update in the REST API:\nhttps://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/update\n\nSchema:\n- `spreadsheetId` (string, required): The ID of the spreadsheet to update.\n- `range` (string, required): The A1 notation of the range to update formulas in (e.g. `"Sheet1!C1:C2"`).\n- `formulas` (array of arrays, required): 2D array of formula strings (e.g. `[["=A1+B1"], ["=A2+B2"]]`).',
      );
    });

    it('dispatches a call and returns the REST response as structured content', async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
        callOperation(registry, sheets, 'update_formulas', {
          spreadsheetId: 'sheet-1',
          range: 'Sheet1!C1:C2',
          formulas,
        }),
      );
      expect(outcome.isError).toBeUndefined();
      expect(outcome.structuredContent).toStrictEqual({ content: response });
      expect(sent(received[0])).toStrictEqual({ values: formulas });
    });

    it('refuses a literal cell before any request is sent, naming where it sits', async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: response }, (sheets) =>
        callOperation(registry, sheets, 'update_formulas', {
          spreadsheetId: 'sheet-1',
          range: 'Sheet1!C1:C2',
          formulas: [['=A1+B1'], ['total']],
        }),
      );
      expect(outcome.isError).toBe(true);
      expect(JSON.stringify(outcome.content)).toContain('formulas');
      expect(received).toHaveLength(0);
    });

    it("answers an upstream rejection with Google's message, after a single call", async () => {
      const { outcome, received } = await overTheWire({ status: 400, body: unparsable }, (sheets) =>
        callOperation(registry, sheets, 'update_formulas', {
          spreadsheetId: 'sheet-1',
          range: 'Nope!C1',
          formulas,
        }),
      );
      expect(outcome.isError).toBe(true);
      expect(outcome.content).toStrictEqual([
        { type: 'text', text: 'Error: Unable to parse range: Nope!C1' },
      ]);
      expect(received).toHaveLength(1);
    });
  });
});
