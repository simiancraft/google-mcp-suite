import { describe, expect, it } from 'bun:test';
import type { sheets_v4 } from '@googleapis/sheets';
import type { GridData } from '../../entities/GridData.js';
import { spreadsheetFields } from '../../lib/spreadsheet.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params?: sheets_v4.Params$Resource$Spreadsheets$Getbydatafilter };

function fakeSheets(captured: Captured, data: sheets_v4.Schema$Spreadsheet): sheets_v4.Sheets {
  return {
    spreadsheets: {
      getByDataFilter: async (params: sheets_v4.Params$Resource$Spreadsheets$Getbydatafilter) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as sheets_v4.Sheets;
}

/** A filtered response whose one cell carries formatting and a chip dropdown beside fields the readout never carries. */
const filtered = {
  spreadsheetId: 'S1',
  spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/S1/edit',
  properties: { title: 'Budget' },
  comments: [{ commentId: 'hidden' }],
  sheets: [
    {
      properties: { sheetId: 7, title: 'Data', index: 0 },
      commentAnchors: [{ anchorId: 'hidden' }],
      merges: [{ sheetId: 7, startRowIndex: 0, endRowIndex: 2 }],
      data: [
        {
          startRow: 1,
          startColumn: 2,
          rowMetadata: [{ pixelSize: 21 }],
          rowData: [
            {
              values: [
                {
                  userEnteredValue: { stringValue: 'Open' },
                  effectiveValue: { stringValue: 'Open' },
                  formattedValue: 'Open',
                  note: 'Status',
                  dataValidation: {
                    condition: {
                      type: 'ONE_OF_LIST',
                      values: [
                        {
                          userEnteredValue: 'Open',
                          dropdownStyle: {
                            backgroundColorStyle: { rgbColor: { green: 1, alpha: 1 } },
                            foregroundColorStyle: { themeColor: 'TEXT' },
                          },
                        },
                        { userEnteredValue: 'Closed' },
                      ],
                      allowMultipleSelections: false,
                    },
                    strict: true,
                    showCustomUi: true,
                    customUiMode: 'CHIP',
                  },
                  userEnteredFormat: {
                    numberFormat: { type: 'TEXT', pattern: '@' },
                    backgroundColor: { red: 0.5 },
                    borders: { top: { style: 'SOLID' } },
                    horizontalAlignment: 'CENTER',
                    textFormat: { bold: true, foregroundColorStyle: { themeColor: 'ACCENT1' } },
                  },
                  effectiveFormat: { wrapStrategy: 'CLIP', textFormat: { fontSize: 10 } },
                  textFormatRuns: [{ format: { italic: true } }],
                  pivotTable: { source: { sheetId: 7 } },
                },
                {},
              ],
            },
          ],
        },
        { rowData: [{ values: [{ userEnteredValue: { numberValue: 0 }, formattedValue: '0' }] }] },
      ],
    },
  ],
};

const sheet = {
  sheetId: 7,
  title: 'Data',
  index: 0,
  merges: [{ sheetId: 7, startRowIndex: 0, endRowIndex: 2 }],
};

const metadata = {
  spreadsheetId: 'S1',
  spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/S1/edit',
  properties: { title: 'Budget' },
  sheets: [sheet],
};

const blocks: GridData[] = [
  {
    startRow: 1,
    startColumn: 2,
    rowData: [
      {
        values: [
          {
            userEnteredValue: { stringValue: 'Open' },
            effectiveValue: { stringValue: 'Open' },
            formattedValue: 'Open',
            note: 'Status',
            dataValidation: {
              condition: {
                type: 'ONE_OF_LIST',
                values: [
                  {
                    userEnteredValue: 'Open',
                    dropdownStyle: {
                      backgroundColorStyle: { rgbColor: { green: 1 } },
                      foregroundColorStyle: { themeColor: 'TEXT' },
                    },
                  },
                  { userEnteredValue: 'Closed' },
                ],
                allowMultipleSelections: false,
              },
              strict: true,
              showCustomUi: true,
              customUiMode: 'CHIP',
            },
            userEnteredFormat: {
              numberFormat: { type: 'TEXT', pattern: '@' },
              backgroundColorStyle: { rgbColor: { red: 0.5 } },
              horizontalAlignment: 'CENTER',
              textFormat: { bold: true, foregroundColorStyle: { themeColor: 'ACCENT1' } },
            },
            effectiveFormat: { wrapStrategy: 'CLIP', textFormat: { fontSize: 10 } },
            textFormatRuns: [{ startIndex: 0, format: { italic: true } }],
          },
          {},
        ],
      },
    ],
  },
  {
    startRow: 0,
    startColumn: 0,
    rowData: [{ values: [{ userEnteredValue: { numberValue: 0 }, formattedValue: '0' }] }],
  },
];

describe('get_spreadsheet_by_data_filter', () => {
  it('reads metadata only by default, sending the metadata mask and no grid flag', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeSheets(captured, filtered),
      schema.input.parse({ spreadsheetId: 'S1', dataFilters: [{ a1Range: 'Data!C2:D2' }] }),
    );
    expect(captured.params).toStrictEqual({
      spreadsheetId: 'S1',
      fields: spreadsheetFields(false, false),
      requestBody: { dataFilters: [{ a1Range: 'Data!C2:D2' }] },
    });
    expect(captured.params?.fields).not.toContain('data(');
    expect(captured.params?.fields).not.toContain('comment');
    expect(result).toEqual(metadata);
    expect(schema.output.parse(result)).toEqual(metadata);
  });

  it('forwards an explicit false grid option and still returns no cells', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeSheets(captured, filtered),
      schema.input.parse({
        spreadsheetId: 'S1',
        dataFilters: [{ gridRange: { sheetId: 7, startRowIndex: 1, endRowIndex: 2 } }],
        includeGridData: false,
      }),
    );
    expect(captured.params).toStrictEqual({
      spreadsheetId: 'S1',
      fields: spreadsheetFields(false, false),
      requestBody: {
        dataFilters: [{ gridRange: { sheetId: 7, startRowIndex: 1, endRowIndex: 2 } }],
        includeGridData: false,
      },
    });
    expect(schema.output.parse(result)).toEqual(metadata);
  });

  it('reads the matched cells across A1, grid range, and developer metadata filters', async () => {
    const captured: Captured = {};
    const dataFilters = [
      { a1Range: 'Data!C2:D2' },
      { gridRange: { sheetId: 7, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0 } },
      {
        developerMetadataLookup: {
          metadataKey: 'region',
          locationType: 'ROW',
          metadataLocation: { sheetId: 7 },
        },
      },
    ];
    const result = await handler(
      fakeSheets(captured, filtered),
      schema.input.parse({ spreadsheetId: 'S1', dataFilters, includeGridData: true }),
    );
    expect(captured.params).toStrictEqual({
      spreadsheetId: 'S1',
      fields: spreadsheetFields(false, true),
      requestBody: { dataFilters, includeGridData: true },
    });
    expect(captured.params?.fields).toContain('data(startRow,startColumn,rowData(values(');
    expect(captured.params?.fields).toContain('customUiMode');
    expect(captured.params?.fields).not.toContain('comment');
    const expected = { ...metadata, sheets: [{ ...sheet, data: blocks }] };
    expect(result).toEqual(expected);
    expect(schema.output.parse(result)).toEqual(expected);
  });

  it('returns an empty block list for a matched sheet that carries no grid data', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeSheets(captured, { spreadsheetId: 'S1', sheets: [{ properties: { sheetId: 3 } }] }),
      { spreadsheetId: 'S1', dataFilters: [{ a1Range: 'A1' }], includeGridData: true },
    );
    expect(schema.output.parse(result)).toEqual({
      spreadsheetId: 'S1',
      sheets: [{ sheetId: 3, data: [] }],
    });
  });

  it('passes through every sheet Google returns for a lone metadata lookup that matches nothing', async () => {
    const captured: Captured = {};
    const dataFilters = [{ developerMetadataLookup: { metadataKey: 'absent' } }];
    const whole = {
      spreadsheetId: 'S1',
      sheets: [
        {
          properties: { sheetId: 7, title: 'Data' },
          data: [{ rowData: [{ values: [{ formattedValue: 'a' }] }] }],
        },
        {
          properties: { sheetId: 8, title: 'Other' },
          data: [{ rowData: [{ values: [{ formattedValue: 'b' }] }] }],
        },
      ],
    };
    const result = await handler(
      fakeSheets(captured, whole),
      schema.input.parse({ spreadsheetId: 'S1', dataFilters, includeGridData: true }),
    );
    expect(captured.params).toStrictEqual({
      spreadsheetId: 'S1',
      fields: spreadsheetFields(false, true),
      requestBody: { dataFilters, includeGridData: true },
    });
    expect(schema.output.parse(result)).toEqual({
      spreadsheetId: 'S1',
      sheets: [
        {
          sheetId: 7,
          title: 'Data',
          data: [{ startRow: 0, startColumn: 0, rowData: [{ values: [{ formattedValue: 'a' }] }] }],
        },
        {
          sheetId: 8,
          title: 'Other',
          data: [{ startRow: 0, startColumn: 0, rowData: [{ values: [{ formattedValue: 'b' }] }] }],
        },
      ],
    });
  });

  it('refuses a data filter without exactly one selector before calling Google', async () => {
    const captured: Captured = {};
    await expect(
      handler(fakeSheets(captured, {}), {
        spreadsheetId: 'S1',
        dataFilters: [{ a1Range: 'A1', gridRange: { sheetId: 0 } }],
      }),
    ).rejects.toThrow(
      'Provide exactly one of a1Range, gridRange, or developerMetadataLookup in each data filter.',
    );
    expect(captured.params).toBeUndefined();
  });

  it('requires at least one data filter and rejects options the read does not carry', () => {
    expect(() => schema.input.parse({ spreadsheetId: 'S1', dataFilters: [] })).toThrow();
    expect(() =>
      schema.input.parse({
        spreadsheetId: 'S1',
        dataFilters: [{ a1Range: 'A1' }],
        commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED',
      }),
    ).toThrow();
  });

  it('survives a bare spreadsheet', async () => {
    const captured: Captured = {};
    const result = await handler(fakeSheets(captured, {}), {
      spreadsheetId: 'S2',
      dataFilters: [{ a1Range: 'A1' }],
    });
    expect(result).toEqual({ spreadsheetId: '' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });
});
