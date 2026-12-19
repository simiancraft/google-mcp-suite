import { describe, expect, it } from 'bun:test';
import { GridData } from '../entities/GridData.js';
import { GRID_DATA_FIELDS, projectGridData } from './grid.js';

type FieldsTree = { [field: string]: FieldsTree | true };

/** Parse a partial-response `fields` selection (`a,b(c,d(e))`) into a tree. */
function parseFields(fields: string): FieldsTree {
  let at = 0;
  const parseGroup = (): FieldsTree => {
    const tree: FieldsTree = {};
    while (at < fields.length && fields[at] !== ')') {
      const start = at;
      while (at < fields.length && !'(),'.includes(fields[at] as string)) at += 1;
      const name = fields.slice(start, at);
      if (fields[at] === '(') {
        at += 1;
        tree[name] = parseGroup();
        at += 1;
      } else {
        tree[name] = true;
      }
      if (fields[at] === ',') at += 1;
    }
    return tree;
  };
  return parseGroup();
}

/** Keep only the selected paths of a value, the way Google applies a `fields` mask. */
function select(value: unknown, tree: FieldsTree | true): unknown {
  if (tree === true || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => select(item, tree));
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key in tree)
      .map(([key, item]) => [key, select(item, tree[key] as FieldsTree | true)]),
  );
}

const white = { red: 1, green: 1, blue: 1 };

/** One block exercising every allowlisted path beside fields the readout must never carry. */
const everything = {
  startRow: 4,
  startColumn: 2,
  rowMetadata: [{ pixelSize: 21 }],
  columnMetadata: [{ pixelSize: 100 }],
  rowData: [
    {
      values: [
        {
          userEnteredValue: { formulaValue: '=1/0' },
          effectiveValue: { errorValue: { type: 'DIVIDE_BY_ZERO', message: 'Division by zero' } },
          formattedValue: '#DIV/0!',
          note: 'Check the divisor',
          hyperlink: 'https://example.com/',
          dataValidation: {
            condition: {
              type: 'ONE_OF_LIST',
              values: [
                {
                  userEnteredValue: 'Open',
                  dropdownStyle: {
                    backgroundColorStyle: { rgbColor: { red: 0.8, green: 1, alpha: 0.5 } },
                    foregroundColorStyle: { themeColor: 'TEXT' },
                  },
                },
                { userEnteredValue: 'Closed', relativeDate: 'TODAY' },
              ],
              allowMultipleSelections: true,
            },
            inputMessage: 'Pick a status',
            strict: true,
            showCustomUi: true,
            customUiMode: 'CHIP',
          },
          userEnteredFormat: {
            numberFormat: { type: 'CURRENCY', pattern: '$#,##0.00' },
            backgroundColor: { red: 0.1, alpha: 1 },
            backgroundColorStyle: { rgbColor: { blue: 0.9, alpha: 1 } },
            borders: { top: { style: 'SOLID' } },
            padding: { top: 2 },
            horizontalAlignment: 'RIGHT',
            verticalAlignment: 'MIDDLE',
            wrapStrategy: 'WRAP',
            textDirection: 'LEFT_TO_RIGHT',
            textRotation: { angle: 45 },
            hyperlinkDisplayType: 'LINKED',
            textFormat: {
              foregroundColor: { green: 0.3 },
              foregroundColorStyle: { themeColor: 'ACCENT1' },
              fontFamily: 'Arial',
              fontSize: 11,
              bold: true,
              italic: false,
              strikethrough: false,
              underline: true,
              link: { uri: 'https://example.com/cell' },
            },
          },
          effectiveFormat: {
            numberFormat: { type: 'CURRENCY', pattern: '$#,##0.00' },
            backgroundColor: white,
            textFormat: { foregroundColor: {}, fontFamily: 'Arial', fontSize: 11 },
          },
          textFormatRuns: [
            { format: { bold: true } },
            { startIndex: 5, format: { link: { uri: 'https://example.com/run' } } },
          ],
          pivotTable: { source: { sheetId: 0 } },
          chipRuns: [{ startIndex: 0, chip: {} }],
          dataSourceTable: { dataSourceId: 'D1' },
          dataSourceFormula: { dataSourceId: 'D1' },
        },
      ],
    },
  ],
};

const everythingProjected: GridData = {
  startRow: 4,
  startColumn: 2,
  rowData: [
    {
      values: [
        {
          userEnteredValue: { formulaValue: '=1/0' },
          effectiveValue: { errorValue: { type: 'DIVIDE_BY_ZERO', message: 'Division by zero' } },
          formattedValue: '#DIV/0!',
          note: 'Check the divisor',
          hyperlink: 'https://example.com/',
          dataValidation: {
            condition: {
              type: 'ONE_OF_LIST',
              values: [
                {
                  userEnteredValue: 'Open',
                  dropdownStyle: {
                    backgroundColorStyle: { rgbColor: { red: 0.8, green: 1 } },
                    foregroundColorStyle: { themeColor: 'TEXT' },
                  },
                },
                { userEnteredValue: 'Closed', relativeDate: 'TODAY' },
              ],
              allowMultipleSelections: true,
            },
            inputMessage: 'Pick a status',
            strict: true,
            showCustomUi: true,
            customUiMode: 'CHIP',
          },
          userEnteredFormat: {
            numberFormat: { type: 'CURRENCY', pattern: '$#,##0.00' },
            backgroundColorStyle: { rgbColor: { blue: 0.9 } },
            horizontalAlignment: 'RIGHT',
            verticalAlignment: 'MIDDLE',
            wrapStrategy: 'WRAP',
            textFormat: {
              foregroundColorStyle: { themeColor: 'ACCENT1' },
              fontFamily: 'Arial',
              fontSize: 11,
              bold: true,
              italic: false,
              strikethrough: false,
              underline: true,
              link: { uri: 'https://example.com/cell' },
            },
          },
          effectiveFormat: {
            numberFormat: { type: 'CURRENCY', pattern: '$#,##0.00' },
            backgroundColorStyle: { rgbColor: white },
            textFormat: {
              foregroundColorStyle: { rgbColor: {} },
              fontFamily: 'Arial',
              fontSize: 11,
            },
          },
          textFormatRuns: [
            { startIndex: 0, format: { bold: true } },
            { startIndex: 5, format: { link: { uri: 'https://example.com/run' } } },
          ],
        },
      ],
    },
  ],
};

/** Project one cell through a single-cell block and parse it through the readout schema. */
function projectCell(cell: object) {
  const block = projectGridData({ rowData: [{ values: [cell] }] });
  expect(GridData.parse(block)).toEqual(block);
  return block.rowData?.[0]?.values?.[0];
}

describe('GRID_DATA_FIELDS', () => {
  it('selects the block offsets and the bounded cell allowlist, leaf by leaf', () => {
    const color = 'red,green,blue';
    const colorStyle = `rgbColor(${color}),themeColor`;
    const value = 'stringValue,numberValue,boolValue,formulaValue,errorValue(type,message)';
    const textFormat = `foregroundColorStyle(${colorStyle}),foregroundColor(${color}),fontFamily,fontSize,bold,italic,strikethrough,underline,link(uri)`;
    const cellFormat = `numberFormat(type,pattern),backgroundColorStyle(${colorStyle}),backgroundColor(${color}),textFormat(${textFormat}),horizontalAlignment,verticalAlignment,wrapStrategy`;
    const validation = `condition(type,values(userEnteredValue,relativeDate,dropdownStyle(backgroundColorStyle(${colorStyle}),foregroundColorStyle(${colorStyle}))),allowMultipleSelections),inputMessage,strict,showCustomUi,customUiMode`;
    expect(GRID_DATA_FIELDS).toBe(
      `startRow,startColumn,rowData(values(userEnteredValue(${value}),effectiveValue(${value}),formattedValue,note,hyperlink,dataValidation(${validation}),userEnteredFormat(${cellFormat}),effectiveFormat(${cellFormat}),textFormatRuns(startIndex,format(${textFormat}))))`,
    );
  });

  it('selects every path the projection reads and nothing it leaves behind', () => {
    const selected = select(everything, parseFields(GRID_DATA_FIELDS));
    // What Google would return under the mask projects exactly like the full resource.
    expect(projectGridData(selected as typeof everything)).toEqual(everythingProjected);
    const wire = JSON.stringify(selected);
    for (const excluded of [
      'rowMetadata',
      'columnMetadata',
      'pivotTable',
      'chipRuns',
      'dataSourceTable',
      'dataSourceFormula',
      'borders',
      'padding',
      'textDirection',
      'textRotation',
      'hyperlinkDisplayType',
      'alpha',
    ]) {
      expect(wire).not.toContain(`"${excluded}"`);
    }
    // The legacy colors are selected, but only to feed the fallback.
    expect(wire).toContain('"backgroundColor"');
    expect(wire).toContain('"foregroundColor"');
  });
});

describe('projectGridData', () => {
  it('projects the bounded cell and leaves every other field behind', () => {
    const block = projectGridData(everything);
    expect(block).toEqual(everythingProjected);
    expect(GridData.parse(block)).toEqual(everythingProjected);
    const wire = JSON.stringify(block);
    for (const excluded of ['pivotTable', 'chipRuns', 'dataSource', 'borders', 'alpha']) {
      expect(wire).not.toContain(excluded);
    }
    expect(wire).not.toContain('"backgroundColor"');
    expect(wire).not.toContain('"foregroundColor"');
  });

  it('defaults omitted zero offsets and survives a bare block', () => {
    expect(projectGridData({})).toEqual({ startRow: 0, startColumn: 0 });
    expect(projectGridData({ startRow: null, startColumn: 3, rowData: [] })).toEqual({
      startRow: 0,
      startColumn: 3,
      rowData: [],
    });
    expect(() => GridData.parse(projectGridData({}))).not.toThrow();
  });

  it('keeps blank rows and blank cells in position', () => {
    const block = projectGridData({
      startRow: 1,
      rowData: [
        { values: [{ formattedValue: 'A2' }, {}, { formattedValue: 'C2' }] },
        {},
        { values: [{}, { formattedValue: 'B4' }] },
      ],
    });
    expect(block).toEqual({
      startRow: 1,
      startColumn: 0,
      rowData: [
        { values: [{ formattedValue: 'A2' }, {}, { formattedValue: 'C2' }] },
        {},
        { values: [{}, { formattedValue: 'B4' }] },
      ],
    });
    expect(GridData.parse(block)).toEqual(block);
  });

  it('keeps false, zero, and the empty string, and cleans nulls', () => {
    expect(
      projectCell({
        userEnteredValue: { boolValue: false, stringValue: null },
        effectiveValue: { numberValue: 0 },
        formattedValue: '',
        note: '',
        hyperlink: null,
      }),
    ).toEqual({
      userEnteredValue: { boolValue: false },
      effectiveValue: { numberValue: 0 },
      formattedValue: '',
      note: '',
    });
    expect(
      projectCell({ userEnteredValue: { stringValue: '' }, effectiveValue: { stringValue: '' } }),
    ).toEqual({ userEnteredValue: { stringValue: '' }, effectiveValue: { stringValue: '' } });
  });

  it('reads a formula with its calculated value and each value kind on both sides', () => {
    expect(
      projectCell({
        userEnteredValue: { formulaValue: '=SUM(A1:A3)' },
        effectiveValue: { numberValue: 6 },
        formattedValue: '6',
      }),
    ).toEqual({
      userEnteredValue: { formulaValue: '=SUM(A1:A3)' },
      effectiveValue: { numberValue: 6 },
      formattedValue: '6',
    });
    const every = {
      stringValue: 's',
      numberValue: 1.5,
      boolValue: true,
      formulaValue: '=A1',
      errorValue: { type: 'N_A', message: 'No match' },
    } as const;
    expect(projectCell({ userEnteredValue: every, effectiveValue: every })).toEqual({
      userEnteredValue: every,
      effectiveValue: every,
    });
  });

  it('narrows the error type, dropping an unknown one without dropping the error', () => {
    for (const type of [
      'ERROR',
      'NULL_VALUE',
      'DIVIDE_BY_ZERO',
      'VALUE',
      'REF',
      'NAME',
      'NUM',
      'N_A',
      'LOADING',
    ] as const) {
      expect(projectCell({ effectiveValue: { errorValue: { type } } })).toEqual({
        effectiveValue: { errorValue: { type } },
      });
    }
    expect(
      projectCell({ effectiveValue: { errorValue: { type: 'BRAND_NEW', message: 'Hm' } } }),
    ).toEqual({ effectiveValue: { errorValue: { message: 'Hm' } } });
    expect(
      projectCell({ effectiveValue: { errorValue: { type: 'ERROR_TYPE_UNSPECIFIED' } } }),
    ).toEqual({ effectiveValue: { errorValue: {} } });
  });

  it('reads an arrow dropdown, an explicit false, and per-option styles', () => {
    expect(
      projectCell({
        dataValidation: {
          condition: {
            type: 'ONE_OF_LIST',
            values: [
              { userEnteredValue: 'Yes', dropdownStyle: {} },
              {
                userEnteredValue: 'No',
                dropdownStyle: { foregroundColorStyle: { rgbColor: { red: 1 } } },
              },
            ],
            allowMultipleSelections: false,
          },
          strict: false,
          showCustomUi: true,
          customUiMode: 'ARROW',
        },
      }),
    ).toEqual({
      dataValidation: {
        condition: {
          type: 'ONE_OF_LIST',
          values: [
            { userEnteredValue: 'Yes', dropdownStyle: {} },
            {
              userEnteredValue: 'No',
              dropdownStyle: { foregroundColorStyle: { rgbColor: { red: 1 } } },
            },
          ],
          allowMultipleSelections: false,
        },
        strict: false,
        showCustomUi: true,
        customUiMode: 'ARROW',
      },
    });
  });

  it('drops unknown validation enums without dropping the rule or a condition value', () => {
    expect(
      projectCell({
        dataValidation: {
          condition: {
            type: 'BRAND_NEW_CONDITION',
            values: [
              { userEnteredValue: 'a', relativeDate: 'NEXT_DECADE' },
              { relativeDate: 'RELATIVE_DATE_UNSPECIFIED' },
              { userEnteredValue: 'c' },
            ],
          },
          customUiMode: 'CUSTOM_UI_MODE_UNSPECIFIED',
          inputMessage: null,
        },
      }),
    ).toEqual({
      dataValidation: {
        condition: { values: [{ userEnteredValue: 'a' }, {}, { userEnteredValue: 'c' }] },
      },
    });
  });

  it('never synthesizes a relative date and survives a bare rule', () => {
    expect(
      projectCell({
        dataValidation: {
          condition: { type: 'DATE_AFTER', values: [{ userEnteredValue: '=TODAY()' }] },
        },
      }),
    ).toEqual({
      dataValidation: {
        condition: { type: 'DATE_AFTER', values: [{ userEnteredValue: '=TODAY()' }] },
      },
    });
    expect(projectCell({ dataValidation: {} })).toEqual({ dataValidation: {} });
    expect(projectCell({ dataValidation: { condition: {} } })).toEqual({
      dataValidation: { condition: {} },
    });
  });

  it('keeps a theme color and prefers the modern color style over the legacy color', () => {
    expect(
      projectCell({
        userEnteredFormat: {
          backgroundColor: { red: 1 },
          backgroundColorStyle: { themeColor: 'ACCENT3' },
          textFormat: {
            foregroundColor: { red: 1 },
            foregroundColorStyle: { rgbColor: { blue: 1 } },
          },
        },
      }),
    ).toEqual({
      userEnteredFormat: {
        backgroundColorStyle: { themeColor: 'ACCENT3' },
        textFormat: { foregroundColorStyle: { rgbColor: { blue: 1 } } },
      },
    });
  });

  it('falls back to the legacy colors when the modern styles are absent', () => {
    expect(
      projectCell({
        effectiveFormat: {
          backgroundColor: { red: 0.5, green: null, alpha: 1 },
          textFormat: { foregroundColor: { blue: 0.25 } },
        },
        textFormatRuns: [{ startIndex: 2, format: { foregroundColor: { green: 1 } } }],
      }),
    ).toEqual({
      effectiveFormat: {
        backgroundColorStyle: { rgbColor: { red: 0.5 } },
        textFormat: { foregroundColorStyle: { rgbColor: { blue: 0.25 } } },
      },
      textFormatRuns: [
        { startIndex: 2, format: { foregroundColorStyle: { rgbColor: { green: 1 } } } },
      ],
    });
  });

  it('drops unknown format enums, keeping the number format pattern', () => {
    expect(
      projectCell({
        userEnteredFormat: {
          numberFormat: { type: 'BRAND_NEW_TYPE', pattern: '0.0' },
          backgroundColorStyle: { themeColor: 'BRAND_NEW_KIND' },
          horizontalAlignment: 'JUSTIFY',
          verticalAlignment: 'VERTICAL_ALIGN_UNSPECIFIED',
          wrapStrategy: 'SQUEEZE',
        },
      }),
    ).toEqual({
      userEnteredFormat: { numberFormat: { pattern: '0.0' }, backgroundColorStyle: {} },
    });
  });

  it('leaves an absent effective format absent and an empty format sparse', () => {
    const cell = projectCell({ userEnteredFormat: {}, userEnteredValue: { stringValue: 'x' } });
    expect(cell).toEqual({ userEnteredFormat: {}, userEnteredValue: { stringValue: 'x' } });
    expect(cell?.effectiveFormat).toBeUndefined();
  });

  it('keeps rich text runs in order, defaulting an omitted start and a missing format', () => {
    expect(
      projectCell({
        textFormatRuns: [
          { format: { italic: true } },
          { startIndex: 4 },
          { startIndex: 9, format: { link: {} } },
          { startIndex: null, format: null },
        ],
      }),
    ).toEqual({
      textFormatRuns: [
        { startIndex: 0, format: { italic: true } },
        { startIndex: 4, format: {} },
        { startIndex: 9, format: {} },
        { startIndex: 0, format: {} },
      ],
    });
  });
});
