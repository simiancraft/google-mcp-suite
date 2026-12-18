import { describe, expect, it } from 'bun:test';
import {
  projectConditionalFormatRule,
  projectNamedRange,
  projectSheetProperties,
  projectSpreadsheet,
} from './spreadsheet.js';

describe('projectSheetProperties', () => {
  it('projects the curated fields and cleans nulls', () => {
    expect(
      projectSheetProperties({
        sheetId: 7,
        title: 'Data',
        index: 1,
        sheetType: 'GRID',
        gridProperties: {
          rowCount: 100,
          columnCount: 10,
          frozenRowCount: 1,
          frozenColumnCount: null,
        },
        hidden: true,
        rightToLeft: true,
      }),
    ).toEqual({
      sheetId: 7,
      title: 'Data',
      index: 1,
      sheetType: 'GRID',
      gridProperties: { rowCount: 100, columnCount: 10, frozenRowCount: 1 },
      hidden: true,
    });
  });

  it('drops unknown sheet types and defaults a missing id', () => {
    expect(projectSheetProperties({ sheetType: 'SOMETHING_NEW' })).toEqual({ sheetId: 0 });
    expect(projectSheetProperties({ sheetId: null, sheetType: 'DATA_SOURCE' })).toEqual({
      sheetId: 0,
      sheetType: 'DATA_SOURCE',
    });
  });

  it('carries the tab color and drops unknown theme colors', () => {
    expect(
      projectSheetProperties({
        sheetId: 3,
        tabColorStyle: { rgbColor: { red: 0.2, green: null, blue: 0.8 } },
      }),
    ).toEqual({ sheetId: 3, tabColorStyle: { rgbColor: { red: 0.2, blue: 0.8 } } });
    expect(
      projectSheetProperties({ sheetId: 3, tabColorStyle: { themeColor: 'ACCENT2' } }),
    ).toEqual({ sheetId: 3, tabColorStyle: { themeColor: 'ACCENT2' } });
    expect(
      projectSheetProperties({ sheetId: 3, tabColorStyle: { themeColor: 'BRAND_NEW_KIND' } }),
    ).toEqual({ sheetId: 3, tabColorStyle: {} });
  });
});

describe('projectSpreadsheet', () => {
  it('flattens sheets to their properties and skips property-less sheets', () => {
    expect(
      projectSpreadsheet({
        spreadsheetId: 'S1',
        spreadsheetUrl: 'https://example.test/S1',
        properties: { title: 'T', locale: null, timeZone: 'UTC', autoRecalc: 'ON_CHANGE' },
        sheets: [{ properties: { sheetId: 0, title: 'A' } }, {}],
      }),
    ).toEqual({
      spreadsheetId: 'S1',
      spreadsheetUrl: 'https://example.test/S1',
      properties: { title: 'T', timeZone: 'UTC', autoRecalc: 'ON_CHANGE' },
      sheets: [{ sheetId: 0, title: 'A' }],
    });
  });

  it('drops unknown recalc intervals and survives a bare resource', () => {
    expect(projectSpreadsheet({ properties: { autoRecalc: 'NEW_INTERVAL' } })).toEqual({
      spreadsheetId: '',
      properties: {},
    });
    expect(projectSpreadsheet({})).toEqual({ spreadsheetId: '' });
  });

  it('carries named ranges', () => {
    expect(
      projectSpreadsheet({
        spreadsheetId: 'S1',
        namedRanges: [{ namedRangeId: 'nr1', name: 'REVENUE', range: { sheetId: 2 } }],
      }),
    ).toEqual({
      spreadsheetId: 'S1',
      namedRanges: [{ namedRangeId: 'nr1', name: 'REVENUE', range: { sheetId: 2 } }],
    });
  });

  it('projects drawings and embedded images only on their own sheet', () => {
    const position = { overlayPosition: { anchorCell: { rowIndex: 2 }, widthPixels: 120 } };
    const result = projectSpreadsheet({
      sheets: [
        {
          properties: { sheetId: 0 },
          drawings: [{ drawingId: 4, position }, { drawingId: 5 }],
          embeddedImages: [{ embeddedImageId: 0, position }, { embeddedImageId: 6 }],
        },
        { properties: { sheetId: 1 } },
      ],
    });
    const projected = {
      overlayPosition: {
        anchorCell: { sheetId: 0, rowIndex: 2, columnIndex: 0 },
        widthPixels: 120,
      },
    };
    expect(result.sheets).toEqual([
      {
        sheetId: 0,
        drawings: [{ drawingId: 4, position: projected }, { drawingId: 5 }],
        embeddedImages: [{ embeddedImageId: 0, position: projected }, { embeddedImageId: 6 }],
      },
      { sheetId: 1 },
    ]);
  });

  it("carries each sheet's filters, protected ranges, rules, banding, groups, slicers, and merges", () => {
    expect(
      projectSpreadsheet({
        spreadsheetId: 'S1',
        sheets: [
          {
            properties: { sheetId: 0, title: 'A' },
            basicFilter: {
              range: { sheetId: 0, startRowIndex: 0, endRowIndex: 20 },
              sortSpecs: [{ dimensionIndex: 1, sortOrder: 'ASCENDING' }],
              filterSpecs: [{ columnIndex: 1, filterCriteria: { hiddenValues: ['archived'] } }],
            },
            filterViews: [
              {
                filterViewId: 11,
                title: 'Open items',
                range: { sheetId: 0, startRowIndex: 0, endRowIndex: 20 },
                filterSpecs: [
                  {
                    columnIndex: 2,
                    filterCriteria: {
                      condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: 'open' }] },
                    },
                  },
                ],
              },
            ],
            merges: [
              {
                sheetId: 0,
                startRowIndex: 0,
                endRowIndex: 2,
                startColumnIndex: 0,
                endColumnIndex: 3,
              },
            ],
            protectedRanges: [
              {
                protectedRangeId: 7,
                range: { sheetId: 0, startRowIndex: 0, endRowIndex: 3 },
                warningOnly: true,
              },
            ],
            conditionalFormats: [
              {
                ranges: [{ sheetId: 0, startColumnIndex: 1, endColumnIndex: 2 }],
                booleanRule: {
                  condition: {
                    type: 'NUMBER_GREATER',
                    values: [{ userEnteredValue: '100', relativeDate: null }],
                  },
                  format: {
                    backgroundColorStyle: { rgbColor: { red: 1 } },
                    textFormat: { bold: true, foregroundColorStyle: { themeColor: 'TEXT' } },
                  },
                },
              },
            ],
            bandedRanges: [
              {
                bandedRangeId: 17,
                range: { sheetId: 0, startRowIndex: 0, endRowIndex: 20 },
                rowProperties: {
                  firstBandColorStyle: { themeColor: 'ACCENT1' },
                  secondBandColorStyle: { rgbColor: { blue: 1 } },
                },
              },
              {
                bandedRangeReference: 'table/4/banding/1',
                columnProperties: {
                  headerColor: { red: 1 },
                  firstBandColor: { green: 1 },
                  secondBandColor: { blue: 1 },
                  footerColor: { red: 0.5, blue: 0.5 },
                },
              },
            ],
            rowGroups: [
              {
                range: { sheetId: 0, dimension: 'ROWS', startIndex: 1, endIndex: 9 },
                depth: 1,
                collapsed: true,
              },
              { range: { sheetId: 0, dimension: 'FUTURE_DIMENSION' }, depth: null },
            ],
            columnGroups: [
              {
                range: { sheetId: 0, dimension: 'COLUMNS', startIndex: 2, endIndex: 5 },
                depth: 1,
                collapsed: false,
              },
            ],
            slicers: [
              {
                slicerId: 21,
                spec: {
                  dataRange: { sheetId: 0, startRowIndex: 0, endRowIndex: 20 },
                  filterCriteria: { hiddenValues: ['archived'] },
                  columnIndex: 1,
                  applyToPivotTables: true,
                  title: 'Status',
                  textFormat: { bold: true },
                  backgroundColor: { red: 0.8, green: 0.9, blue: 1 },
                  horizontalAlignment: 'LEFT',
                },
                position: {
                  overlayPosition: {
                    anchorCell: { sheetId: 0, rowIndex: 0, columnIndex: 5 },
                    widthPixels: 300,
                    heightPixels: 180,
                  },
                },
              },
              {},
            ],
          },
        ],
      }),
    ).toEqual({
      spreadsheetId: 'S1',
      sheets: [
        {
          sheetId: 0,
          title: 'A',
          basicFilter: {
            range: { sheetId: 0, startRowIndex: 0, endRowIndex: 20 },
            sortSpecs: [{ dimensionIndex: 1, sortOrder: 'ASCENDING' }],
            filterSpecs: [{ columnIndex: 1, filterCriteria: { hiddenValues: ['archived'] } }],
          },
          filterViews: [
            {
              filterViewId: 11,
              title: 'Open items',
              range: { sheetId: 0, startRowIndex: 0, endRowIndex: 20 },
              filterSpecs: [
                {
                  columnIndex: 2,
                  filterCriteria: {
                    condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: 'open' }] },
                  },
                },
              ],
            },
          ],
          merges: [
            {
              sheetId: 0,
              startRowIndex: 0,
              endRowIndex: 2,
              startColumnIndex: 0,
              endColumnIndex: 3,
            },
          ],
          protectedRanges: [
            {
              protectedRangeId: 7,
              range: { sheetId: 0, startRowIndex: 0, endRowIndex: 3 },
              warningOnly: true,
            },
          ],
          conditionalFormats: [
            {
              ranges: [{ sheetId: 0, startColumnIndex: 1, endColumnIndex: 2 }],
              booleanRule: {
                condition: {
                  type: 'NUMBER_GREATER',
                  values: [{ userEnteredValue: '100' }],
                },
                format: {
                  backgroundColorStyle: { rgbColor: { red: 1 } },
                  textFormat: { bold: true, foregroundColorStyle: { themeColor: 'TEXT' } },
                },
              },
            },
          ],
          bandedRanges: [
            {
              bandedRangeId: 17,
              range: { sheetId: 0, startRowIndex: 0, endRowIndex: 20 },
              rowProperties: {
                firstBandColorStyle: { themeColor: 'ACCENT1' },
                secondBandColorStyle: { rgbColor: { blue: 1 } },
              },
            },
            {
              bandedRangeReference: 'table/4/banding/1',
              columnProperties: {
                headerColorStyle: { rgbColor: { red: 1 } },
                firstBandColorStyle: { rgbColor: { green: 1 } },
                secondBandColorStyle: { rgbColor: { blue: 1 } },
                footerColorStyle: { rgbColor: { red: 0.5, blue: 0.5 } },
              },
            },
          ],
          rowGroups: [
            {
              range: { sheetId: 0, dimension: 'ROWS', startIndex: 1, endIndex: 9 },
              depth: 1,
              collapsed: true,
            },
            { range: { sheetId: 0 }, depth: 0 },
          ],
          columnGroups: [
            {
              range: { sheetId: 0, dimension: 'COLUMNS', startIndex: 2, endIndex: 5 },
              depth: 1,
              collapsed: false,
            },
          ],
          slicers: [
            {
              slicerId: 21,
              spec: {
                dataRange: { sheetId: 0, startRowIndex: 0, endRowIndex: 20 },
                filterCriteria: { hiddenValues: ['archived'] },
                columnIndex: 1,
                applyToPivotTables: true,
                title: 'Status',
                textFormat: { bold: true },
                backgroundColorStyle: { rgbColor: { red: 0.8, green: 0.9, blue: 1 } },
                horizontalAlignment: 'LEFT',
              },
              position: {
                overlayPosition: {
                  anchorCell: { sheetId: 0, rowIndex: 0, columnIndex: 5 },
                  widthPixels: 300,
                  heightPixels: 180,
                },
              },
            },
            { slicerId: 0 },
          ],
        },
      ],
    });
  });

  it('leaves absent band colors and an absent slicer background undefined', () => {
    const [sheet] =
      projectSpreadsheet({
        spreadsheetId: 'S1',
        sheets: [
          {
            properties: { sheetId: 4 },
            bandedRanges: [
              {
                bandedRangeId: 9,
                rowProperties: { headerColorStyle: { themeColor: 'ACCENT1' } },
              },
            ],
            slicers: [{ slicerId: 5, spec: { title: 'Region', columnIndex: 2 } }],
          },
        ],
      }).sheets ?? [];
    expect(sheet).toEqual({
      sheetId: 4,
      bandedRanges: [
        { bandedRangeId: 9, rowProperties: { headerColorStyle: { themeColor: 'ACCENT1' } } },
      ],
      slicers: [{ slicerId: 5, spec: { title: 'Region', columnIndex: 2 } }],
    });
    const rowProperties = sheet?.bandedRanges?.[0]?.rowProperties;
    expect(rowProperties?.firstBandColorStyle).toBeUndefined();
    expect(rowProperties?.secondBandColorStyle).toBeUndefined();
    expect(sheet?.slicers?.[0]?.spec?.backgroundColorStyle).toBeUndefined();
  });
});

describe('projectConditionalFormatRule', () => {
  it('keeps an unrecognized condition type instead of dropping the rule', () => {
    expect(
      projectConditionalFormatRule({
        ranges: [{ sheetId: 0 }],
        booleanRule: { condition: { type: 'SOME_FUTURE_TYPE' } },
      }),
    ).toEqual({
      ranges: [{ sheetId: 0 }],
      booleanRule: { condition: { type: 'SOME_FUTURE_TYPE' } },
    });
  });

  it('projects a gradient rule, reading the deprecated color field for old sheets', () => {
    expect(
      projectConditionalFormatRule({
        ranges: [{ sheetId: 3, startRowIndex: 1, endRowIndex: 121 }],
        gradientRule: {
          minpoint: { color: { red: 1 }, type: 'MIN' },
          midpoint: {
            colorStyle: { rgbColor: { red: 1, green: 1 } },
            type: 'PERCENT',
            value: '50',
          },
          maxpoint: { colorStyle: { themeColor: 'ACCENT1' }, type: 'MAX' },
        },
      }),
    ).toEqual({
      ranges: [{ sheetId: 3, startRowIndex: 1, endRowIndex: 121 }],
      gradientRule: {
        minpoint: { colorStyle: { rgbColor: { red: 1 } }, type: 'MIN' },
        midpoint: { colorStyle: { rgbColor: { red: 1, green: 1 } }, type: 'PERCENT', value: '50' },
        maxpoint: { colorStyle: { themeColor: 'ACCENT1' }, type: 'MAX' },
      },
    });
  });

  it('survives a bare rule', () => {
    expect(projectConditionalFormatRule({})).toEqual({});
  });

  it('falls back to the deprecated boolean-rule color fields for old sheets', () => {
    expect(
      projectConditionalFormatRule({
        ranges: [{ sheetId: 0 }],
        booleanRule: {
          condition: { type: 'NOT_BLANK' },
          format: {
            backgroundColor: { red: 1 },
            textFormat: { foregroundColor: { blue: 1 }, bold: true },
          },
        },
      }),
    ).toEqual({
      ranges: [{ sheetId: 0 }],
      booleanRule: {
        condition: { type: 'NOT_BLANK' },
        format: {
          backgroundColorStyle: { rgbColor: { red: 1 } },
          textFormat: { foregroundColorStyle: { rgbColor: { blue: 1 } }, bold: true },
        },
      },
    });
  });

  it('leaves a boolean rule without a condition, colors, or text format sparse', () => {
    const bare = projectConditionalFormatRule({ booleanRule: { format: {} } });
    expect(bare).toEqual({ booleanRule: { format: {} } });
    expect(bare.booleanRule?.condition).toBeUndefined();
    expect(bare.booleanRule?.format?.backgroundColorStyle).toBeUndefined();
    expect(bare.booleanRule?.format?.textFormat).toBeUndefined();

    const colorless = projectConditionalFormatRule({
      booleanRule: { format: { textFormat: { italic: true, strikethrough: null } } },
    });
    expect(colorless).toEqual({ booleanRule: { format: { textFormat: { italic: true } } } });
    expect(colorless.booleanRule?.format?.textFormat?.foregroundColorStyle).toBeUndefined();
  });

  it('leaves absent gradient points and a colorless point sparse', () => {
    const empty = projectConditionalFormatRule({ gradientRule: {} });
    expect(empty).toEqual({ gradientRule: {} });
    expect(empty.gradientRule?.minpoint).toBeUndefined();
    expect(empty.gradientRule?.midpoint).toBeUndefined();
    expect(empty.gradientRule?.maxpoint).toBeUndefined();

    const colorless = projectConditionalFormatRule({
      gradientRule: { minpoint: { type: 'MIN' }, maxpoint: { type: 'NUMBER', value: '10' } },
    });
    expect(colorless).toEqual({
      gradientRule: { minpoint: { type: 'MIN' }, maxpoint: { type: 'NUMBER', value: '10' } },
    });
    expect(colorless.gradientRule?.minpoint?.colorStyle).toBeUndefined();
  });
});

describe('projectNamedRange', () => {
  it('projects the fields and cleans nulls', () => {
    expect(
      projectNamedRange({
        namedRangeId: 'nr1',
        name: 'FG_PRICE',
        range: {
          sheetId: 1,
          startRowIndex: 3,
          endRowIndex: null,
          startColumnIndex: 0,
          endColumnIndex: 1,
        },
      }),
    ).toEqual({
      namedRangeId: 'nr1',
      name: 'FG_PRICE',
      range: { sheetId: 1, startRowIndex: 3, startColumnIndex: 0, endColumnIndex: 1 },
    });
  });

  it('survives a bare resource', () => {
    expect(projectNamedRange({})).toEqual({});
    expect(projectNamedRange({ namedRangeId: null, name: null })).toEqual({});
  });
});
