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
import { copy_sheet_to_another_spreadsheet } from './index.js';
import { schema } from './schema.js';

const copy = { spreadsheetId: 'source-1', sheetId: 7, destinationSpreadsheetId: 'destination-2' };
// The new sheet as REST returns it: SheetProperties, with a field the curated
// SheetProperties entity does not carry (rightToLeft).
const created = {
  sheetId: 1840291,
  title: 'Copy of Data',
  index: 3,
  sheetType: 'GRID',
  gridProperties: { rowCount: 50, columnCount: 5, frozenRowCount: 1 },
  rightToLeft: true,
};
// An error envelope in Google's REST shape. The message is illustrative, not captured.
const notFound = {
  error: { code: 404, message: 'Requested entity was not found.', status: 'NOT_FOUND' },
};

function fakeSheets(data: Record<string, unknown>) {
  const calls: unknown[] = [];
  const copyTo = async (params: unknown) => {
    calls.push(params);
    return { data };
  };
  return {
    sheets: { spreadsheets: { sheets: { copyTo } } } as unknown as sheets_v4.Sheets,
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

describe('copy_sheet_to_another_spreadsheet', () => {
  it('addresses the source by path and the destination in the body, and returns the new sheet as content', async () => {
    const { sheets, calls } = fakeSheets(created);
    const result = await handler(sheets, schema.input.parse(copy));
    expect(calls).toStrictEqual([
      {
        spreadsheetId: 'source-1',
        sheetId: 7,
        requestBody: { destinationSpreadsheetId: 'destination-2' },
      },
    ]);
    expect(schema.output.parse(result)).toStrictEqual({ content: created });
    expect(result).not.toHaveProperty('content.status');
  });

  it('copies sheet 0, whose ID is falsy', async () => {
    const { sheets, calls } = fakeSheets(created);
    await handler(sheets, schema.input.parse({ ...copy, sheetId: 0 }));
    expect(calls).toMatchObject([{ spreadsheetId: 'source-1', sheetId: 0 }]);
  });

  it('projects exactly what Google returned, without inventing a field', async () => {
    const { sheets } = fakeSheets({ title: 'Copy of Data' });
    const result = await handler(sheets, schema.input.parse(copy));
    expect(schema.output.parse(result)).toStrictEqual({ content: { title: 'Copy of Data' } });
  });

  it('sends one POST to copyTo on the source sheet, naming the destination alone', async () => {
    const { outcome, received } = await overTheWire({ status: 200, body: created }, (sheets) =>
      handler(sheets, schema.input.parse(copy)),
    );
    expect(received.map(({ method, path }) => ({ method, path }))).toStrictEqual([
      { method: 'POST', path: '/v4/spreadsheets/source-1/sheets/7:copyTo' },
    ]);
    expect(sent(received[0])).toStrictEqual({ destinationSpreadsheetId: 'destination-2' });
    expect(schema.output.parse(outcome)).toStrictEqual({ content: created });
  });

  it('requires all three fields, a whole-number sheet ID, and no other key', () => {
    expect(schema.input.safeParse(copy).success).toBe(true);
    for (const key of ['spreadsheetId', 'sheetId', 'destinationSpreadsheetId']) {
      const { [key as keyof typeof copy]: _dropped, ...rest } = copy;
      expect(schema.input.safeParse(rest).success).toBe(false);
    }
    for (const malformed of [
      { sheetId: '7' },
      { sheetId: 7.5 },
      { destinationSpreadsheetId: 2 },
      { sourceSheetId: 7 },
      { newSheetName: 'Copy' },
    ]) {
      expect(schema.input.safeParse({ ...copy, ...malformed }).success).toBe(false);
    }
  });

  // The definition is exercised alone, through a registry that exists only
  // here; service.test.ts covers it in the served surface, beside the methods.
  describe('as a served definition', () => {
    const registry: Record<string, AnyOperation<sheets_v4.Sheets>> = {
      copy_sheet_to_another_spreadsheet,
    };

    it('lists the transcribed name, schemas, hints, and source', () => {
      const [definition, ...rest] = toolDefinitions(registry);
      expect(rest).toHaveLength(0);
      expect(definition).toMatchObject({
        name: 'copy_sheet_to_another_spreadsheet',
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: true,
        },
        _meta: {
          [SOURCE_META_KEY]:
            'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/copy_sheet_to_another_spreadsheet',
        },
        inputSchema: {
          type: 'object',
          required: ['spreadsheetId', 'sheetId', 'destinationSpreadsheetId'],
          additionalProperties: false,
          properties: {
            spreadsheetId: { type: 'string' },
            sheetId: { type: 'integer' },
            destinationSpreadsheetId: { type: 'string' },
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
        'destinationSpreadsheetId',
      ]);
      // Google's served output schema requires no member, so neither does this one.
      expect(definition?.outputSchema).not.toHaveProperty('required');
      expect(schema.output.parse({})).toStrictEqual({});
    });

    // The text Google's server sends for the tool, less its trailing newline.
    it("carries the reference page's whole description", () => {
      expect(copy_sheet_to_another_spreadsheet.description).toBe(
        'Copies a single sheet from a spreadsheet to another spreadsheet.\n\nCorresponds to spreadsheets.sheets.copyTo in the REST API:\nhttps://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.sheets/copyTo\n\nSchema:\n- `spreadsheetId` (string, required): The ID of the spreadsheet containing the sheet to copy.\n- `sheetId` (integer, required): The ID of the sheet to copy.\n- `destinationSpreadsheetId` (string, required): The ID of the spreadsheet to copy the sheet to.',
      );
    });

    it('dispatches a call and returns the new sheet as structured content', async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: created }, (sheets) =>
        callOperation(registry, sheets, 'copy_sheet_to_another_spreadsheet', copy),
      );
      expect(outcome.isError).toBeUndefined();
      expect(outcome.structuredContent).toStrictEqual({ content: created });
      expect(received.map(({ path }) => path)).toStrictEqual([
        '/v4/spreadsheets/source-1/sheets/7:copyTo',
      ]);
    });

    it('refuses an unknown argument before any request is sent', async () => {
      const { outcome, received } = await overTheWire({ status: 200, body: created }, (sheets) =>
        callOperation(registry, sheets, 'copy_sheet_to_another_spreadsheet', {
          ...copy,
          newSheetName: 'Q3 copy',
        }),
      );
      expect(outcome.isError).toBe(true);
      expect(JSON.stringify(outcome.content)).toContain('newSheetName');
      expect(received).toHaveLength(0);
    });

    it("answers an upstream rejection with Google's message, after a single call", async () => {
      const { outcome, received } = await overTheWire({ status: 404, body: notFound }, (sheets) =>
        callOperation(registry, sheets, 'copy_sheet_to_another_spreadsheet', {
          ...copy,
          destinationSpreadsheetId: 'missing',
        }),
      );
      expect(outcome.isError).toBe(true);
      expect(outcome.content).toStrictEqual([
        { type: 'text', text: 'Error: Requested entity was not found.' },
      ]);
      expect(received).toHaveLength(1);
    });
  });
});
