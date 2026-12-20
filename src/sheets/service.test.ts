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

  it('rejects a method that takes the name of a tool', () => {
    const collision = { get_values: methods.rest_get_values };
    expect(() => mergeOperations(tools, collision)).toThrow('Duplicate operation name: get_values');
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

  it('registers each MCP tool once, beside every method, under a unique name', () => {
    expect(Object.keys(tools)).toEqual([
      'get_values',
      'get_spreadsheet',
      'update_spreadsheet',
      'update_values',
      'update_formulas',
      'insert_dimension',
      'append_values',
      'batch_clear_values',
      'copy_sheet_to_another_spreadsheet',
    ]);
    for (const name of Object.keys(tools)) {
      expect(methods).not.toHaveProperty(name);
      expect(listed(name)).toHaveLength(1);
    }
    const names = definitions.map((definition) => definition.name);
    expect(new Set(names).size).toBe(names.length);
    expect(definitions).toHaveLength(Object.keys(methods).length + Object.keys(tools).length);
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

/**
 * A Sheets client whose values resource keeps what was written, by range, and
 * records every call. It stores a write as sent; it does not evaluate anything.
 */
function fakeValues() {
  const cells = new Map<string, unknown[][]>();
  const calls: { method: 'get' | 'update'; params: Record<string, unknown> }[] = [];
  const values = {
    update: async (params: {
      spreadsheetId: string;
      range: string;
      requestBody: { values: unknown[][] };
    }) => {
      calls.push({ method: 'update', params });
      cells.set(params.range, params.requestBody.values);
      const [first = []] = params.requestBody.values;
      return {
        data: {
          spreadsheetId: params.spreadsheetId,
          updatedRange: params.range,
          updatedRows: params.requestBody.values.length,
          updatedColumns: first.length,
          updatedCells: params.requestBody.values.flat().length,
        },
      };
    },
    get: async (params: { range: string; majorDimension?: string }) => {
      calls.push({ method: 'get', params });
      const stored = cells.get(params.range);
      return {
        data: {
          range: params.range,
          majorDimension: params.majorDimension ?? 'ROWS',
          ...(stored && { values: stored }),
        },
      };
    },
  };
  return { sheets: { spreadsheets: { values } } as unknown as sheets_v4.Sheets, calls };
}

// get_values, update_values, and update_formulas are Google's GA tools. The
// REST methods that held the first two names are served as rest_get_values
// and rest_update_values, with the arguments, results, and hints they had.
describe('sheets GA range tools beside their REST methods', () => {
  const definitions = toolDefinitions(service.operations);
  const listed = (name: string) => definitions.find((definition) => definition.name === name);
  const hints = (name: string) => listed(name)?.annotations;
  const source = (name: string) => listed(name)?._meta?.[SOURCE_META_KEY];
  const inputs = (name: string) => Object.keys(listed(name)?.inputSchema.properties ?? {});
  const call = (sheets: sheets_v4.Sheets, name: string, args: Record<string, unknown>) =>
    callOperation(service.operations, sheets, name, args);

  it("lists each GA name with its tool page, Google's hints, and the page's inputs", () => {
    const page = 'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/';
    expect(source('get_values')).toBe(`${page}get_values`);
    expect(source('update_values')).toBe(`${page}update_values`);
    expect(source('update_formulas')).toBe(`${page}update_formulas`);
    expect(hints('get_values')).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    });
    for (const write of ['update_values', 'update_formulas']) {
      expect(hints(write)).toEqual({
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      });
    }
    expect(inputs('get_values')).toEqual(['spreadsheetId', 'range']);
    expect(inputs('update_values')).toEqual(['spreadsheetId', 'range', 'values']);
    expect(inputs('update_formulas')).toEqual(['spreadsheetId', 'range', 'formulas']);
  });

  it('keeps each former contract whole under its rest name', () => {
    const page = 'https://developers.google.com/workspace/sheets/api/reference/rest/v4/';
    expect(methods).not.toHaveProperty('get_values');
    expect(methods).not.toHaveProperty('update_values');
    expect(source('rest_get_values')).toBe(`${page}spreadsheets.values/get`);
    expect(source('rest_update_values')).toBe(`${page}spreadsheets.values/update`);
    expect(hints('rest_get_values')).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(hints('rest_update_values')).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(inputs('rest_get_values')).toEqual([
      'spreadsheetId',
      'range',
      'majorDimension',
      'valueRenderOption',
      'dateTimeRenderOption',
    ]);
    expect(inputs('rest_update_values')).toEqual([
      'spreadsheetId',
      'range',
      'values',
      'majorDimension',
      'valueInputOption',
      'includeValuesInResponse',
      'responseValueRenderOption',
      'responseDateTimeRenderOption',
    ]);
    expect(listed('rest_update_values')?.inputSchema.required).toEqual([
      'spreadsheetId',
      'range',
      'values',
      'valueInputOption',
    ]);
    expect(listed('rest_get_values')?.outputSchema?.properties).toHaveProperty('majorDimension');
    expect(listed('rest_update_values')?.outputSchema?.properties).toHaveProperty('updatedCells');
  });

  it('refuses the former arguments under a GA name, before any call', async () => {
    const { sheets, calls } = fakeValues();
    const read = await call(sheets, 'get_values', {
      spreadsheetId: 'SS',
      range: 'Sheet1!A1:B2',
      valueRenderOption: 'UNFORMATTED_VALUE',
    });
    const write = await call(sheets, 'update_values', {
      spreadsheetId: 'SS',
      range: 'Sheet1!A1:B2',
      values: [['x']],
      valueInputOption: 'USER_ENTERED',
    });
    expect(read.isError).toBe(true);
    expect(JSON.stringify(read.content)).toContain('valueRenderOption');
    expect(write.isError).toBe(true);
    expect(JSON.stringify(write.content)).toContain('valueInputOption');
    expect(calls).toHaveLength(0);
  });

  it('round-trips a range: update_values writes it and both reads return it', async () => {
    const grid = [
      ['Name', 'Score'],
      ['Ada', 100],
    ];
    const { sheets, calls } = fakeValues();
    const written = await call(sheets, 'update_values', {
      spreadsheetId: 'SS',
      range: 'Sheet1!A1:B2',
      values: grid,
    });
    const read = await call(sheets, 'get_values', { spreadsheetId: 'SS', range: 'Sheet1!A1:B2' });
    const rest = await call(sheets, 'rest_get_values', {
      spreadsheetId: 'SS',
      range: 'Sheet1!A1:B2',
      majorDimension: 'ROWS',
    });
    expect(written.structuredContent).toStrictEqual({
      content: {
        spreadsheetId: 'SS',
        updatedRange: 'Sheet1!A1:B2',
        updatedRows: 2,
        updatedColumns: 2,
        updatedCells: 4,
      },
    });
    expect(read.structuredContent).toEqual({ range: 'Sheet1!A1:B2', values: grid });
    expect(rest.structuredContent).toEqual({
      range: 'Sheet1!A1:B2',
      majorDimension: 'ROWS',
      values: grid,
    });
    expect(calls).toStrictEqual([
      {
        method: 'update',
        params: {
          spreadsheetId: 'SS',
          range: 'Sheet1!A1:B2',
          valueInputOption: 'RAW',
          requestBody: { values: grid },
        },
      },
      { method: 'get', params: { spreadsheetId: 'SS', range: 'Sheet1!A1:B2' } },
      {
        method: 'get',
        params: { spreadsheetId: 'SS', range: 'Sheet1!A1:B2', majorDimension: 'ROWS' },
      },
    ]);
  });

  it('sends one string as a literal through update_values and as a formula through update_formulas', async () => {
    const cell = [['=A1+B1']];
    const { sheets, calls } = fakeValues();
    const literal = await call(sheets, 'update_values', {
      spreadsheetId: 'SS',
      range: 'Sheet1!C1',
      values: cell,
    });
    const formula = await call(sheets, 'update_formulas', {
      spreadsheetId: 'SS',
      range: 'Sheet1!C1',
      formulas: cell,
    });
    const typed = await call(sheets, 'rest_update_values', {
      spreadsheetId: 'SS',
      range: 'Sheet1!C1',
      values: cell,
      valueInputOption: 'USER_ENTERED',
    });
    expect([literal.isError, formula.isError, typed.isError]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(calls.map(({ params }) => params)).toStrictEqual([
      {
        spreadsheetId: 'SS',
        range: 'Sheet1!C1',
        valueInputOption: 'RAW',
        requestBody: { values: cell },
      },
      {
        spreadsheetId: 'SS',
        range: 'Sheet1!C1',
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: cell },
      },
      {
        spreadsheetId: 'SS',
        range: 'Sheet1!C1',
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: cell },
      },
    ]);
    // The REST method keeps its focused result; the tools return the response under content.
    expect(typed.structuredContent).toEqual({
      spreadsheetId: 'SS',
      updatedRange: 'Sheet1!C1',
      updatedRows: 1,
      updatedColumns: 1,
      updatedCells: 1,
    });
    expect(formula.structuredContent).toEqual({ content: typed.structuredContent });
  });

  it('refuses a literal in update_formulas and a formulas field in update_values, before any call', async () => {
    const { sheets, calls } = fakeValues();
    const literal = await call(sheets, 'update_formulas', {
      spreadsheetId: 'SS',
      range: 'Sheet1!C1:C2',
      formulas: [['=A1+B1'], [100]],
    });
    const misplaced = await call(sheets, 'update_values', {
      spreadsheetId: 'SS',
      range: 'Sheet1!C1',
      formulas: [['=A1+B1']],
    });
    expect(literal.isError).toBe(true);
    expect(misplaced.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});

/**
 * A Sheets client that records every batchUpdate and copyTo call. batchUpdate
 * answers with one empty reply per request; copyTo answers with a new sheet
 * in the destination, carrying a field the curated projection drops.
 */
function fakeStructure() {
  const calls: { method: 'batchUpdate' | 'copyTo'; params: Record<string, unknown> }[] = [];
  const spreadsheets = {
    batchUpdate: async (params: {
      spreadsheetId: string;
      requestBody: { requests: unknown[] };
    }) => {
      calls.push({ method: 'batchUpdate', params });
      return {
        data: {
          spreadsheetId: params.spreadsheetId,
          replies: params.requestBody.requests.map(() => ({})),
        },
      };
    },
    sheets: {
      copyTo: async (params: Record<string, unknown>) => {
        calls.push({ method: 'copyTo', params });
        return {
          data: {
            sheetId: 42,
            title: 'Copy of Data',
            index: 3,
            sheetType: 'GRID',
            rightToLeft: true,
          },
        };
      },
    },
  };
  return { sheets: { spreadsheets } as unknown as sheets_v4.Sheets, calls };
}

// insert_dimension and copy_sheet_to_another_spreadsheet are Google's GA
// tools. The REST method that held the first name is served as
// rest_insert_dimension with the arguments, result, and hints it had. No
// method held the second name: copy_sheet keeps its own key and contract.
describe('sheets GA insert and copy tools beside their REST methods', () => {
  const definitions = toolDefinitions(service.operations);
  const listed = (name: string) => definitions.filter((definition) => definition.name === name);
  const hints = (name: string) => listed(name)[0]?.annotations;
  const source = (name: string) => listed(name)[0]?._meta?.[SOURCE_META_KEY];
  const inputs = (name: string) => Object.keys(listed(name)[0]?.inputSchema.properties ?? {});
  const outputs = (name: string) => Object.keys(listed(name)[0]?.outputSchema?.properties ?? {});
  const call = (sheets: sheets_v4.Sheets, name: string, args: Record<string, unknown>) =>
    callOperation(service.operations, sheets, name, args);
  const ga = {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  };
  const rest = { ...ga, openWorldHint: false };

  it("lists each GA name once, with its tool page, Google's hints, and the page's inputs", () => {
    const page = 'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/';
    for (const name of ['insert_dimension', 'copy_sheet_to_another_spreadsheet']) {
      expect(listed(name)).toHaveLength(1);
      expect(source(name)).toBe(`${page}${name}`);
      expect(hints(name)).toEqual(ga);
      expect(outputs(name)).toEqual(['content']);
    }
    expect(inputs('insert_dimension')).toEqual([
      'spreadsheetId',
      'sheetId',
      'dimension',
      'startIndex',
      'endIndex',
      'inheritFromBefore',
    ]);
    expect(listed('insert_dimension')[0]?.inputSchema.required).toEqual([
      'spreadsheetId',
      'sheetId',
      'dimension',
      'startIndex',
      'endIndex',
    ]);
    expect(inputs('copy_sheet_to_another_spreadsheet')).toEqual([
      'spreadsheetId',
      'sheetId',
      'destinationSpreadsheetId',
    ]);
  });

  it('keeps the former insert contract whole under rest_insert_dimension', () => {
    expect(methods).not.toHaveProperty('insert_dimension');
    expect(listed('rest_insert_dimension')).toHaveLength(1);
    expect(source('rest_insert_dimension')).toBe(
      'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/request#InsertDimensionRequest',
    );
    expect(hints('rest_insert_dimension')).toEqual(rest);
    expect(inputs('rest_insert_dimension')).toEqual([
      'spreadsheetId',
      'range',
      'inheritFromBefore',
    ]);
    expect(listed('rest_insert_dimension')[0]?.inputSchema).toMatchObject({
      required: ['spreadsheetId', 'range'],
      properties: {
        range: {
          required: ['sheetId', 'dimension', 'startIndex', 'endIndex'],
          additionalProperties: false,
        },
      },
    });
    expect(outputs('rest_insert_dimension')).toEqual(['spreadsheetId']);
  });

  it('keeps copy_sheet under its own key, page, hints, and projected result', () => {
    expect(methods).toHaveProperty('copy_sheet');
    expect(methods).not.toHaveProperty('copy_sheet_to_another_spreadsheet');
    expect(tools).not.toHaveProperty('copy_sheet');
    expect(listed('copy_sheet')).toHaveLength(1);
    expect(source('copy_sheet')).toBe(
      'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.sheets/copyTo',
    );
    expect(hints('copy_sheet')).toEqual(rest);
    expect(inputs('copy_sheet')).toEqual(['spreadsheetId', 'sheetId', 'destinationSpreadsheetId']);
    expect(outputs('copy_sheet')).toContain('sheetId');
    expect(outputs('copy_sheet')).not.toContain('content');
  });

  it('refuses each insert contract under the other name, before any call', async () => {
    const { sheets, calls } = fakeStructure();
    const range = { sheetId: 7, dimension: 'ROWS', startIndex: 2, endIndex: 4 };
    const former = await call(sheets, 'insert_dimension', { spreadsheetId: 'SS', range });
    const flat = await call(sheets, 'rest_insert_dimension', { spreadsheetId: 'SS', ...range });
    expect(former.isError).toBe(true);
    expect(JSON.stringify(former.content)).toContain('range');
    expect(flat.isError).toBe(true);
    expect(JSON.stringify(flat.content)).toContain('sheetId');
    expect(calls).toHaveLength(0);
  });

  it('sends one request from either insert, for rows and for columns, and answers in its own shape', async () => {
    for (const range of [
      { sheetId: 7, dimension: 'ROWS', startIndex: 2, endIndex: 4 },
      { sheetId: 0, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 },
    ]) {
      const { sheets, calls } = fakeStructure();
      const tool = await call(sheets, 'insert_dimension', { spreadsheetId: 'SS', ...range });
      const method = await call(sheets, 'rest_insert_dimension', { spreadsheetId: 'SS', range });
      const request = {
        method: 'batchUpdate' as const,
        params: {
          spreadsheetId: 'SS',
          requestBody: { requests: [{ insertDimension: { range } }] },
        },
      };
      expect([tool.isError, method.isError]).toEqual([undefined, undefined]);
      expect(calls).toStrictEqual([request, request]);
      expect(tool.structuredContent).toStrictEqual({
        content: { spreadsheetId: 'SS', replies: [{}] },
      });
      expect(method.structuredContent).toStrictEqual({ spreadsheetId: 'SS' });
    }
  });

  it('refuses an empty span and inheritance at the first index under either insert name', async () => {
    const { sheets, calls } = fakeStructure();
    const empty = { sheetId: 7, dimension: 'ROWS', startIndex: 3, endIndex: 3 };
    const first = { sheetId: 7, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 };
    const refused = [
      await call(sheets, 'insert_dimension', { spreadsheetId: 'SS', ...empty }),
      await call(sheets, 'rest_insert_dimension', { spreadsheetId: 'SS', range: empty }),
      await call(sheets, 'insert_dimension', {
        spreadsheetId: 'SS',
        ...first,
        inheritFromBefore: true,
      }),
      await call(sheets, 'rest_insert_dimension', {
        spreadsheetId: 'SS',
        range: first,
        inheritFromBefore: true,
      }),
    ];
    expect(refused.map((result) => result.isError)).toEqual([true, true, true, true]);
    expect(calls).toHaveLength(0);
  });

  it('copies between two spreadsheets through either key: one call each, the new sheet in each shape', async () => {
    const args = { spreadsheetId: 'SRC', sheetId: 7, destinationSpreadsheetId: 'DST' };
    const { sheets, calls } = fakeStructure();
    const tool = await call(sheets, 'copy_sheet_to_another_spreadsheet', args);
    const method = await call(sheets, 'copy_sheet', args);
    const request = {
      method: 'copyTo' as const,
      params: {
        spreadsheetId: 'SRC',
        sheetId: 7,
        requestBody: { destinationSpreadsheetId: 'DST' },
      },
    };
    expect([tool.isError, method.isError]).toEqual([undefined, undefined]);
    expect(calls).toStrictEqual([request, request]);
    // The tool returns the REST SheetProperties whole; the method returns its projection.
    expect(tool.structuredContent).toStrictEqual({
      content: {
        sheetId: 42,
        title: 'Copy of Data',
        index: 3,
        sheetType: 'GRID',
        rightToLeft: true,
      },
    });
    expect(method.structuredContent).toEqual({
      sheetId: 42,
      title: 'Copy of Data',
      index: 3,
      sheetType: 'GRID',
    });
  });
});

/**
 * A Sheets client whose values resource holds one table on Sheet1, starting
 * with a header and one row, and records every call. An append lands after the
 * table's last row and answers as REST does: the table's range before the
 * append, then the range and counts written. A clear answers with the ranges
 * it was given.
 */
function fakeTable() {
  const rows: unknown[][] = [
    ['Name', 'Score'],
    ['Ada', 100],
  ];
  const calls: { method: 'append' | 'batchClear'; params: Record<string, unknown> }[] = [];
  const values = {
    append: async (params: { spreadsheetId: string; requestBody: { values: unknown[][] } }) => {
      calls.push({ method: 'append', params });
      const before = rows.length;
      rows.push(...params.requestBody.values);
      return {
        data: {
          spreadsheetId: params.spreadsheetId,
          tableRange: `Sheet1!A1:B${before}`,
          updates: {
            spreadsheetId: params.spreadsheetId,
            updatedRange: `Sheet1!A${before + 1}:B${rows.length}`,
            updatedRows: params.requestBody.values.length,
            updatedColumns: 2,
            updatedCells: params.requestBody.values.flat().length,
          },
        },
      };
    },
    batchClear: async (params: { spreadsheetId: string; requestBody: { ranges: string[] } }) => {
      calls.push({ method: 'batchClear', params });
      return {
        data: { spreadsheetId: params.spreadsheetId, clearedRanges: params.requestBody.ranges },
      };
    },
  };
  return { sheets: { spreadsheets: { values } } as unknown as sheets_v4.Sheets, calls, rows };
}

// append_values and batch_clear_values are Google's GA tools. The REST methods
// that held those names are served as rest_append_values and
// rest_batch_clear_values, with the arguments, results, and hints they had.
describe('sheets GA append and batch clear tools beside their REST methods', () => {
  const definitions = toolDefinitions(service.operations);
  const listed = (name: string) => definitions.find((definition) => definition.name === name);
  const hints = (name: string) => listed(name)?.annotations;
  const source = (name: string) => listed(name)?._meta?.[SOURCE_META_KEY];
  const inputs = (name: string) => Object.keys(listed(name)?.inputSchema.properties ?? {});
  const call = (sheets: sheets_v4.Sheets, name: string, args: Record<string, unknown>) =>
    callOperation(service.operations, sheets, name, args);

  it("lists each GA name with its tool page, Google's hints, and the page's inputs", () => {
    const page = 'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/';
    for (const name of ['append_values', 'batch_clear_values']) {
      expect(source(name)).toBe(`${page}${name}`);
      expect(hints(name)).toEqual({
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      });
      expect(listed(name)?.outputSchema?.properties).toEqual({
        content: expect.objectContaining({ type: 'object', additionalProperties: {} }),
      });
    }
    expect(inputs('append_values')).toEqual(['spreadsheetId', 'range', 'values']);
    expect(inputs('batch_clear_values')).toEqual(['spreadsheetId', 'ranges']);
    expect(listed('append_values')?.inputSchema.required).toEqual([
      'spreadsheetId',
      'range',
      'values',
    ]);
    expect(listed('batch_clear_values')?.inputSchema.required).toEqual(['spreadsheetId', 'ranges']);
  });

  it('keeps each former contract whole under its rest name', () => {
    const page = 'https://developers.google.com/workspace/sheets/api/reference/rest/v4/';
    expect(methods).not.toHaveProperty('append_values');
    expect(methods).not.toHaveProperty('batch_clear_values');
    expect(source('rest_append_values')).toBe(`${page}spreadsheets.values/append`);
    expect(source('rest_batch_clear_values')).toBe(`${page}spreadsheets.values/batchClear`);
    expect(hints('rest_append_values')).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    });
    expect(hints('rest_batch_clear_values')).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(inputs('rest_append_values')).toEqual([
      'spreadsheetId',
      'range',
      'values',
      'majorDimension',
      'valueInputOption',
      'insertDataOption',
      'includeValuesInResponse',
      'responseValueRenderOption',
      'responseDateTimeRenderOption',
    ]);
    expect(listed('rest_append_values')?.inputSchema.required).toEqual([
      'spreadsheetId',
      'range',
      'values',
      'valueInputOption',
    ]);
    expect(inputs('rest_batch_clear_values')).toEqual(['spreadsheetId', 'ranges']);
    expect(listed('rest_batch_clear_values')?.inputSchema.properties).toMatchObject({
      ranges: { minItems: 1 },
    });
    expect(Object.keys(listed('rest_append_values')?.outputSchema?.properties ?? {})).toEqual([
      'spreadsheetId',
      'tableRange',
      'updates',
    ]);
    expect(Object.keys(listed('rest_batch_clear_values')?.outputSchema?.properties ?? {})).toEqual([
      'spreadsheetId',
      'clearedRanges',
    ]);
  });

  it('refuses the former append arguments under the GA name, before any call', async () => {
    const { sheets, calls } = fakeTable();
    const former = await call(sheets, 'append_values', {
      spreadsheetId: 'SS',
      range: 'Sheet1!A1',
      values: [['Grace', 95]],
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
    });
    expect(former.isError).toBe(true);
    expect(JSON.stringify(former.content)).toContain('valueInputOption');
    expect(JSON.stringify(former.content)).toContain('insertDataOption');
    expect(calls).toHaveLength(0);
  });

  it('appends after the table through either name, and reports where the rows landed', async () => {
    const { sheets, calls, rows } = fakeTable();
    const tool = await call(sheets, 'append_values', {
      spreadsheetId: 'SS',
      range: 'Sheet1!A1',
      values: [['Grace', 95]],
    });
    const rest = await call(sheets, 'rest_append_values', {
      spreadsheetId: 'SS',
      range: 'Sheet1!A1',
      values: [['Linus', '=B2-12']],
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
    });
    expect([tool.isError, rest.isError]).toEqual([undefined, undefined]);
    expect(rows).toStrictEqual([
      ['Name', 'Score'],
      ['Ada', 100],
      ['Grace', 95],
      ['Linus', '=B2-12'],
    ]);
    expect(calls).toStrictEqual([
      {
        method: 'append',
        params: {
          spreadsheetId: 'SS',
          range: 'Sheet1!A1',
          valueInputOption: 'RAW',
          requestBody: { values: [['Grace', 95]] },
        },
      },
      {
        method: 'append',
        params: {
          spreadsheetId: 'SS',
          range: 'Sheet1!A1',
          valueInputOption: 'USER_ENTERED',
          insertDataOption: 'INSERT_ROWS',
          requestBody: { values: [['Linus', '=B2-12']] },
        },
      },
    ]);
    // The tool returns the response under content; the REST method keeps its focused result.
    expect(tool.structuredContent).toStrictEqual({
      content: {
        spreadsheetId: 'SS',
        tableRange: 'Sheet1!A1:B2',
        updates: {
          spreadsheetId: 'SS',
          updatedRange: 'Sheet1!A3:B3',
          updatedRows: 1,
          updatedColumns: 2,
          updatedCells: 2,
        },
      },
    });
    expect(rest.structuredContent).toEqual({
      spreadsheetId: 'SS',
      tableRange: 'Sheet1!A1:B3',
      updates: {
        spreadsheetId: 'SS',
        updatedRange: 'Sheet1!A4:B4',
        updatedRows: 1,
        updatedColumns: 2,
        updatedCells: 2,
      },
    });
  });

  it('clears several ranges through either name: under content for the tool, at the top level for the method', async () => {
    const ranges = ['Sheet1!A2:B2', 'Sheet1!D1:E10'];
    const { sheets, calls } = fakeTable();
    const tool = await call(sheets, 'batch_clear_values', { spreadsheetId: 'SS', ranges });
    const rest = await call(sheets, 'rest_batch_clear_values', { spreadsheetId: 'SS', ranges });
    expect([tool.isError, rest.isError]).toEqual([undefined, undefined]);
    // The former arguments are the tool's arguments, so the same call reaches the same REST request.
    const sent = {
      method: 'batchClear' as const,
      params: { spreadsheetId: 'SS', requestBody: { ranges } },
    };
    expect(calls).toStrictEqual([sent, sent]);
    expect(tool.structuredContent).toStrictEqual({
      content: { spreadsheetId: 'SS', clearedRanges: ranges },
    });
    expect(tool.structuredContent).not.toHaveProperty('clearedRanges');
    expect(rest.structuredContent).toEqual({ spreadsheetId: 'SS', clearedRanges: ranges });
  });

  it('refuses an empty range list under the rest name only', async () => {
    const { sheets, calls } = fakeTable();
    const rest = await call(sheets, 'rest_batch_clear_values', { spreadsheetId: 'SS', ranges: [] });
    expect(rest.isError).toBe(true);
    expect(calls).toHaveLength(0);
    const tool = await call(sheets, 'batch_clear_values', { spreadsheetId: 'SS', ranges: [] });
    expect(tool.isError).toBeUndefined();
    expect(calls).toStrictEqual([
      { method: 'batchClear', params: { spreadsheetId: 'SS', requestBody: { ranges: [] } } },
    ]);
  });
});
