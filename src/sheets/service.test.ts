import { describe, expect, it } from 'bun:test';
import type { sheets_v4 } from '@googleapis/sheets';
import { mergeOperations, SOURCE_META_KEY } from '../lib/operation.js';
import { callOperation, toolDefinitions } from '../lib/server.js';
import { fakeCredentials } from '../lib/testing/fake-credentials.js';
import { methods } from './methods/registry.js';
import { service } from './service.js';
import { tools } from './tools/registry.js';

describe('sheets service definition', () => {
  it('names the service and carries its merged operations and instructions', () => {
    expect(service.name).toBe('sheets');
    expect(Object.keys(service.operations)).toEqual([
      ...Object.keys(tools),
      ...Object.keys(methods),
    ]);
    expect(service.instructions).toBeTruthy();
    expect(service.runAuth).toBeDefined();
    expect(service.staleCredentials).toBeDefined();
  });

  it('rejects a tool that collides with a method', () => {
    const collision = { get_values: methods.get_values };
    expect(() => mergeOperations(collision, methods)).toThrow(
      'Duplicate operation name: get_values',
    );
  });

  it('builds the Sheets client for an account from its stored token', async () => {
    const restore = fakeCredentials('someone');
    try {
      const client = await service.client('someone');
      expect(client.spreadsheets).toBeDefined();
    } finally {
      restore();
    }
  });
});

/** A Sheets client whose batchUpdate records its params and answers with `respond`. */
function fakeSheets(respond: () => Promise<{ data: Record<string, unknown> }>) {
  const calls: unknown[] = [];
  const batchUpdate = async (params: unknown) => {
    calls.push(params);
    return respond();
  };
  return { sheets: { spreadsheets: { batchUpdate } } as unknown as sheets_v4.Sheets, calls };
}

// The raw GA tool and the purpose-named methods are served side by side: the
// tool takes any ordered batch, and a method such as duplicate_sheet keeps its
// own arguments, projection, source page, and hints.
describe('sheets served surface', () => {
  const definitions = toolDefinitions(service.operations);
  const listed = (name: string) => definitions.filter((definition) => definition.name === name);

  it('registers update_spreadsheet once, as the one MCP tool beside every method', () => {
    expect(Object.keys(tools)).toEqual(['update_spreadsheet']);
    expect(methods).not.toHaveProperty('update_spreadsheet');
    expect(listed('update_spreadsheet')).toHaveLength(1);
    expect(definitions).toHaveLength(Object.keys(methods).length + 1);
  });

  it("lists update_spreadsheet with Google's tool page, hints, and open request items", () => {
    expect(listed('update_spreadsheet')[0]).toMatchObject({
      description: tools.update_spreadsheet.description,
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
        required: ['spreadsheetId', 'requests'],
        additionalProperties: false,
        properties: {
          requests: { type: 'array', items: { type: 'object', additionalProperties: {} } },
          writeControl: { additionalProperties: false },
        },
      },
      outputSchema: { properties: { content: { type: 'object', additionalProperties: {} } } },
    });
  });

  it('lists duplicate_sheet with its own REST page, hints, and strict arguments', () => {
    const [definition, ...rest] = listed('duplicate_sheet');
    expect(rest).toHaveLength(0);
    expect(definition).toMatchObject({
      description: methods.duplicate_sheet.description,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      _meta: {
        [SOURCE_META_KEY]:
          'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/request#DuplicateSheetRequest',
      },
      inputSchema: { required: ['spreadsheetId', 'sourceSheetId'], additionalProperties: false },
    });
    expect(Object.keys(definition?.inputSchema.properties ?? {})).toEqual([
      'spreadsheetId',
      'sourceSheetId',
      'insertSheetIndex',
      'newSheetId',
      'newSheetName',
    ]);
  });

  it('dispatches a mixed batch as one batchUpdate, requests and replies in order', async () => {
    const requests = [
      { addSheet: { properties: { sheetId: 7, title: 'Q3' } } },
      { addTable: { table: { name: 'Orders', range: { sheetId: 7 } } } },
      { duplicateSheet: { sourceSheetId: 7, newSheetName: 'Q3 copy' } },
    ];
    const data = {
      spreadsheetId: 'SS',
      replies: [
        { addSheet: { properties: { sheetId: 7, title: 'Q3' } } },
        {},
        { duplicateSheet: { properties: { sheetId: 8, title: 'Q3 copy', index: 2 } } },
      ],
    };
    const { sheets, calls } = fakeSheets(async () => ({ data }));
    const result = await callOperation(service.operations, sheets, 'update_spreadsheet', {
      spreadsheetId: 'SS',
      requests,
    });
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toStrictEqual({ content: data });
    expect(calls).toStrictEqual([{ spreadsheetId: 'SS', requestBody: { requests } }]);
  });

  it('dispatches duplicate_sheet with its own arguments and sheet-properties result', async () => {
    const { sheets, calls } = fakeSheets(async () => ({
      data: {
        replies: [{ duplicateSheet: { properties: { sheetId: 8, title: 'Q3 copy', index: 2 } } }],
      },
    }));
    const result = await callOperation(service.operations, sheets, 'duplicate_sheet', {
      spreadsheetId: 'SS',
      sourceSheetId: 7,
      newSheetName: 'Q3 copy',
    });
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual({ sheetId: 8, title: 'Q3 copy', index: 2 });
    expect(calls).toStrictEqual([
      {
        spreadsheetId: 'SS',
        requestBody: {
          requests: [{ duplicateSheet: { sourceSheetId: 7, newSheetName: 'Q3 copy' } }],
        },
      },
    ]);
  });

  it("answers a rejected batch with Google's message in the error envelope", async () => {
    const { sheets, calls } = fakeSheets(async () => {
      throw new Error('Invalid requests[0]: No request set.');
    });
    const result = await callOperation(service.operations, sheets, 'update_spreadsheet', {
      spreadsheetId: 'SS',
      requests: [{}],
    });
    expect(result.isError).toBe(true);
    expect(result.content).toStrictEqual([
      { type: 'text', text: 'Error: Invalid requests[0]: No request set.' },
    ]);
    expect(calls).toHaveLength(1);
  });
});
