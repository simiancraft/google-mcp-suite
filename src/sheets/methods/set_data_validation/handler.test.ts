import { describe, expect, it } from 'bun:test';
import type { sheets_v4 } from '@googleapis/sheets';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params?: sheets_v4.Params$Resource$Spreadsheets$Batchupdate };

function fakeSheets(captured: Captured): sheets_v4.Sheets {
  return {
    spreadsheets: {
      batchUpdate: async (params: sheets_v4.Params$Resource$Spreadsheets$Batchupdate) => {
        captured.params = params;
        return { data: {} };
      },
    },
  } as unknown as sheets_v4.Sheets;
}

describe('set_data_validation', () => {
  it('sets a dropdown rule over a range', async () => {
    const captured: Captured = {};
    const result = await handler(fakeSheets(captured), {
      spreadsheetId: 'SS',
      range: {
        sheetId: 3,
        startRowIndex: 1,
        endRowIndex: 121,
        startColumnIndex: 4,
        endColumnIndex: 5,
      },
      rule: {
        condition: {
          type: 'ONE_OF_LIST',
          values: [
            { userEnteredValue: 'never' },
            { userEnteredValue: '5.50@18' },
            { userEnteredValue: '5.00@36' },
          ],
        },
        strict: true,
        showCustomUi: true,
      },
    });
    expect(captured.params).toEqual({
      spreadsheetId: 'SS',
      requestBody: {
        requests: [
          {
            setDataValidation: {
              range: {
                sheetId: 3,
                startRowIndex: 1,
                endRowIndex: 121,
                startColumnIndex: 4,
                endColumnIndex: 5,
              },
              rule: {
                condition: {
                  type: 'ONE_OF_LIST',
                  values: [
                    { userEnteredValue: 'never' },
                    { userEnteredValue: '5.50@18' },
                    { userEnteredValue: '5.00@36' },
                  ],
                },
                strict: true,
                showCustomUi: true,
              },
            },
          },
        ],
      },
    });
    expect(result).toEqual({ spreadsheetId: 'SS' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('carries filteredRowsIncluded when provided', async () => {
    const captured: Captured = {};
    await handler(fakeSheets(captured), {
      spreadsheetId: 'SS',
      range: { sheetId: 0 },
      rule: { condition: { type: 'TEXT_IS_EMAIL' } },
      filteredRowsIncluded: true,
    });
    expect(captured.params?.requestBody?.requests?.[0]).toEqual({
      setDataValidation: {
        range: { sheetId: 0 },
        rule: { condition: { type: 'TEXT_IS_EMAIL' } },
        filteredRowsIncluded: true,
      },
    });
  });

  const range = {
    sheetId: 3,
    startRowIndex: 1,
    endRowIndex: 9,
    startColumnIndex: 0,
    endColumnIndex: 1,
  };

  /** Parse the arguments as the server would, run the handler, and return the rule sent to Google. */
  async function sentRule(rule: unknown): Promise<unknown> {
    const captured: Captured = {};
    const args = schema.input.parse({ spreadsheetId: 'SS', range, rule });
    const result = await handler(fakeSheets(captured), args);
    expect(() => schema.output.parse(result)).not.toThrow();
    const requests = captured.params?.requestBody?.requests;
    expect(requests).toHaveLength(1);
    expect(requests?.[0]?.setDataValidation?.range).toEqual(range);
    return requests?.[0]?.setDataValidation?.rule;
  }

  it('sets a multi-select chip dropdown with per-option styles', async () => {
    const rule = {
      condition: {
        type: 'ONE_OF_LIST',
        values: [
          {
            userEnteredValue: 'open',
            dropdownStyle: {
              backgroundColorStyle: { rgbColor: { red: 0.8, green: 0.9, blue: 1 } },
              foregroundColorStyle: { themeColor: 'ACCENT1' },
            },
          },
          {
            userEnteredValue: 'closed',
            dropdownStyle: { backgroundColorStyle: { themeColor: 'ACCENT2' } },
          },
          { userEnteredValue: 'unstyled' },
        ],
        allowMultipleSelections: true,
      },
      strict: true,
      showCustomUi: true,
      customUiMode: 'CHIP',
    };
    expect(await sentRule(rule)).toStrictEqual(rule);
  });

  it('sets an arrow dropdown with multiple selections explicitly off', async () => {
    const rule = {
      condition: {
        type: 'ONE_OF_LIST',
        values: [{ userEnteredValue: 'yes' }, { userEnteredValue: 'no' }],
        allowMultipleSelections: false,
      },
      showCustomUi: true,
      customUiMode: 'ARROW',
    };
    expect(await sentRule(rule)).toStrictEqual(rule);
  });

  it('sends no chip field for a rule that names none', async () => {
    const rule = {
      condition: { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'yes' }] },
      showCustomUi: true,
    };
    expect(await sentRule(rule)).toStrictEqual(rule);
  });

  it('refuses an unknown UI mode and unknown style keys', () => {
    const parse = (rule: unknown) =>
      schema.input.safeParse({ spreadsheetId: 'SS', range, rule }).success;
    expect(parse({ condition: { type: 'ONE_OF_LIST' }, customUiMode: 'CHIP' })).toBe(true);
    expect(
      parse({ condition: { type: 'ONE_OF_LIST' }, customUiMode: 'CUSTOM_UI_MODE_UNSPECIFIED' }),
    ).toBe(false);
    expect(
      parse({
        condition: {
          type: 'ONE_OF_LIST',
          values: [{ userEnteredValue: 'open', dropdownStyle: { backgroundColor: { red: 1 } } }],
        },
      }),
    ).toBe(false);
    expect(parse({ condition: { type: 'ONE_OF_LIST', allowMultipleSelection: true } })).toBe(false);
  });
});
