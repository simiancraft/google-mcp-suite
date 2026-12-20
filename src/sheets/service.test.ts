import { describe, expect, it } from 'bun:test';
import type { sheets_v4 } from '@googleapis/sheets';
import { mergeOperations, SOURCE_META_KEY } from '../lib/operation.js';
import { callOperation, toolDefinitions } from '../lib/server.js';
import { fakeCredentials } from '../lib/testing/fake-credentials.js';
import { spreadsheetFields } from './lib/spreadsheet.js';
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

/** A Sheets client whose batchUpdate and get record their params and answer with `respond`. */
function fakeSheets(respond: () => Promise<{ data: Record<string, unknown> }>) {
  const calls: unknown[] = [];
  const record = async (params: unknown) => {
    calls.push(params);
    return respond();
  };
  const spreadsheets = { batchUpdate: record, get: record };
  return { sheets: { spreadsheets } as unknown as sheets_v4.Sheets, calls };
}

// The raw GA tool and the purpose-named methods are served side by side: the
// tool takes any ordered batch, and a method such as duplicate_sheet keeps its
// own arguments, projection, source page, and hints.
describe('sheets served surface', () => {
  const definitions = toolDefinitions(service.operations);
  const listed = (name: string) => definitions.filter((definition) => definition.name === name);

  it('registers each MCP tool once, beside every method, under unique wire names', () => {
    expect(Object.keys(tools)).toEqual(['get_spreadsheet', 'update_spreadsheet']);
    expect(methods).not.toHaveProperty('update_spreadsheet');
    expect(listed('update_spreadsheet')).toHaveLength(1);
    expect(definitions).toHaveLength(Object.keys(methods).length + Object.keys(tools).length);
    const names = definitions.map((definition) => definition.name);
    expect(new Set(names).size).toBe(names.length);
  });

  // get_spreadsheet is Google's tool; the REST method that held the name is
  // served as rest_get_spreadsheet with its arguments, projection, and hints.
  it('reserves get_spreadsheet for the tool and serves the method as rest_get_spreadsheet', () => {
    expect(methods).not.toHaveProperty('get_spreadsheet');
    expect(tools).not.toHaveProperty('rest_get_spreadsheet');
    expect(listed('get_spreadsheet')).toHaveLength(1);
    expect(listed('rest_get_spreadsheet')).toHaveLength(1);
    expect(() =>
      mergeOperations(tools, { ...methods, get_spreadsheet: methods.rest_get_spreadsheet }),
    ).toThrow('Duplicate operation name: get_spreadsheet');
  });

  it("lists get_spreadsheet with Google's tool page, hints, and the four selectors", () => {
    const [definition] = listed('get_spreadsheet');
    expect(definition).toMatchObject({
      description: tools.get_spreadsheet.description,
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
        required: ['spreadsheetId'],
        additionalProperties: false,
        properties: {
          includeGridData: { type: 'boolean' },
          fields: { type: 'array', items: { type: 'string' } },
          ranges: { type: 'array', items: { type: 'string' } },
          commentsIncluded: { type: 'boolean' },
        },
      },
      outputSchema: { properties: { content: { type: 'object', additionalProperties: {} } } },
    });
    expect(Object.keys(definition?.inputSchema.properties ?? {})).toEqual([
      'spreadsheetId',
      'includeGridData',
      'fields',
      'ranges',
      'commentsIncluded',
    ]);
  });

  it('lists rest_get_spreadsheet with its REST page, hints, arguments, and projection', () => {
    const [definition] = listed('rest_get_spreadsheet');
    expect(definition).toMatchObject({
      description: methods.rest_get_spreadsheet.description,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      _meta: {
        [SOURCE_META_KEY]:
          'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/get',
      },
      inputSchema: { required: ['spreadsheetId'], additionalProperties: false },
      outputSchema: {
        properties: { spreadsheetId: { type: 'string' }, sheets: { type: 'array' } },
      },
    });
    expect(Object.keys(definition?.inputSchema.properties ?? {})).toEqual([
      'spreadsheetId',
      'ranges',
      'includeGridData',
      'commentsViewMode',
    ]);
    expect(definition?.outputSchema).not.toHaveProperty('properties.content');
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

  it('dispatches get_spreadsheet as one unprojected read under content', async () => {
    const data = {
      spreadsheetId: 'SS',
      properties: { title: 'Budget', spreadsheetTheme: { primaryFontFamily: 'Arial' } },
      sheets: [{ properties: { sheetId: 7, title: 'Q3' }, charts: [{ chartId: 3 }] }],
    };
    const { sheets, calls } = fakeSheets(async () => ({ data }));
    const result = await callOperation(service.operations, sheets, 'get_spreadsheet', {
      spreadsheetId: 'SS',
      ranges: ['Q3!A1:B2'],
      fields: ['spreadsheetId', 'properties', 'sheets.properties', 'sheets.charts'],
    });
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toStrictEqual({ content: data });
    expect(calls).toStrictEqual([
      {
        spreadsheetId: 'SS',
        ranges: ['Q3!A1:B2'],
        fields: 'spreadsheetId,properties,sheets.properties,sheets.charts',
      },
    ]);
  });

  it('dispatches rest_get_spreadsheet with its own arguments, mask, and projection', async () => {
    const { sheets, calls } = fakeSheets(async () => ({
      data: {
        spreadsheetId: 'SS',
        properties: { title: 'Budget', spreadsheetTheme: { primaryFontFamily: 'Arial' } },
        sheets: [{ properties: { sheetId: 7, title: 'Q3' }, charts: [{ chartId: 3 }] }],
      },
    }));
    const result = await callOperation(service.operations, sheets, 'rest_get_spreadsheet', {
      spreadsheetId: 'SS',
      commentsViewMode: 'COMMENTS_VIEW_MODE_OMITTED',
    });
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual({
      spreadsheetId: 'SS',
      properties: { title: 'Budget' },
      sheets: [{ sheetId: 7, title: 'Q3' }],
    });
    expect(calls).toStrictEqual([
      {
        spreadsheetId: 'SS',
        commentsViewMode: 'COMMENTS_VIEW_MODE_OMITTED',
        fields: spreadsheetFields(),
      },
    ]);
  });

  it("refuses each read the other's comment argument before any request is sent", async () => {
    const { sheets, calls } = fakeSheets(async () => ({ data: {} }));
    const onTool = await callOperation(service.operations, sheets, 'get_spreadsheet', {
      spreadsheetId: 'SS',
      commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED',
    });
    const onMethod = await callOperation(service.operations, sheets, 'rest_get_spreadsheet', {
      spreadsheetId: 'SS',
      commentsIncluded: true,
    });
    expect(onTool.isError).toBe(true);
    expect(JSON.stringify(onTool.content)).toContain('commentsViewMode');
    expect(onMethod.isError).toBe(true);
    expect(JSON.stringify(onMethod.content)).toContain('commentsIncluded');
    expect(calls).toHaveLength(0);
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
