import { describe, expect, it } from 'bun:test';
import {
  projectProtectedRange,
  toConditionalFormatRule,
  toConditionValue,
  toDataValidationRule,
  toEditors,
} from './rules.js';

describe('toConditionValue', () => {
  it('carries a literal value', () => {
    expect(toConditionValue({ userEnteredValue: '=B1' })).toEqual({ userEnteredValue: '=B1' });
  });

  it('carries a relative date', () => {
    expect(toConditionValue({ relativeDate: 'PAST_WEEK' })).toEqual({ relativeDate: 'PAST_WEEK' });
  });

  it('refuses both set and neither set', () => {
    expect(() => toConditionValue({})).toThrow('exactly one of userEnteredValue or relativeDate');
    expect(() => toConditionValue({ userEnteredValue: '1', relativeDate: 'TODAY' })).toThrow(
      'exactly one of userEnteredValue or relativeDate',
    );
  });
});

describe('toConditionalFormatRule', () => {
  it('carries a boolean rule with condition values', () => {
    expect(
      toConditionalFormatRule({
        ranges: [{ sheetId: 3, startRowIndex: 1, endRowIndex: 10 }],
        booleanRule: {
          condition: { type: 'NUMBER_GREATER', values: [{ userEnteredValue: '100' }] },
          format: { textFormat: { bold: true } },
        },
      }),
    ).toEqual({
      ranges: [{ sheetId: 3, startRowIndex: 1, endRowIndex: 10 }],
      booleanRule: {
        condition: { type: 'NUMBER_GREATER', values: [{ userEnteredValue: '100' }] },
        format: { textFormat: { bold: true } },
      },
    });
  });

  it('carries a gradient rule, dropping the absent midpoint', () => {
    expect(
      toConditionalFormatRule({
        ranges: [{ sheetId: 0 }],
        gradientRule: {
          minpoint: { colorStyle: { rgbColor: { red: 1 } }, type: 'MIN' },
          maxpoint: { colorStyle: { rgbColor: { green: 1 } }, type: 'PERCENTILE', value: '90' },
        },
      }),
    ).toEqual({
      ranges: [{ sheetId: 0 }],
      gradientRule: {
        minpoint: { colorStyle: { rgbColor: { red: 1 } }, type: 'MIN' },
        maxpoint: { colorStyle: { rgbColor: { green: 1 } }, type: 'PERCENTILE', value: '90' },
      },
    });
  });

  it('refuses a rule with both or neither of booleanRule and gradientRule', () => {
    expect(() => toConditionalFormatRule({ ranges: [{ sheetId: 0 }] })).toThrow(
      'exactly one of booleanRule or gradientRule',
    );
    expect(() =>
      toConditionalFormatRule({
        ranges: [{ sheetId: 0 }],
        booleanRule: {
          condition: { type: 'NOT_BLANK' },
          format: {},
        },
        gradientRule: {
          minpoint: { colorStyle: { rgbColor: {} }, type: 'MIN' },
          maxpoint: { colorStyle: { rgbColor: {} }, type: 'MAX' },
        },
      }),
    ).toThrow('exactly one of booleanRule or gradientRule');
  });
});

describe('toDataValidationRule', () => {
  it('carries the condition and the optional flags provided', () => {
    expect(
      toDataValidationRule({
        condition: {
          type: 'ONE_OF_LIST',
          values: [{ userEnteredValue: 'never' }, { userEnteredValue: '5.50@18' }],
        },
        inputMessage: 'Pick a payoff plan.',
        strict: true,
        showCustomUi: true,
      }),
    ).toEqual({
      condition: {
        type: 'ONE_OF_LIST',
        values: [{ userEnteredValue: 'never' }, { userEnteredValue: '5.50@18' }],
      },
      inputMessage: 'Pick a payoff plan.',
      strict: true,
      showCustomUi: true,
    });
  });

  it('sends no chip field when none is provided', () => {
    expect(
      toDataValidationRule({
        condition: { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'never' }] },
        showCustomUi: true,
      }),
    ).toStrictEqual({
      condition: { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'never' }] },
      showCustomUi: true,
    });
  });

  it('carries a multi-select chip dropdown, each chip field at its own level', () => {
    expect(
      toDataValidationRule({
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
        showCustomUi: true,
        customUiMode: 'CHIP',
      }),
    ).toStrictEqual({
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
      showCustomUi: true,
      customUiMode: 'CHIP',
    });
  });

  it('carries the arrow mode and an explicit false multi-select flag', () => {
    expect(
      toDataValidationRule({
        condition: {
          type: 'ONE_OF_RANGE',
          values: [{ userEnteredValue: '=Lists!A1:A5' }],
          allowMultipleSelections: false,
        },
        showCustomUi: true,
        customUiMode: 'ARROW',
      }),
    ).toStrictEqual({
      condition: {
        type: 'ONE_OF_RANGE',
        values: [{ userEnteredValue: '=Lists!A1:A5' }],
        allowMultipleSelections: false,
      },
      showCustomUi: true,
      customUiMode: 'ARROW',
    });
  });

  it('keeps the condition value and color oneofs on a styled value', () => {
    expect(() =>
      toDataValidationRule({
        condition: {
          type: 'ONE_OF_LIST',
          values: [{ dropdownStyle: { backgroundColorStyle: { themeColor: 'ACCENT1' } } }],
        },
      }),
    ).toThrow('exactly one of userEnteredValue or relativeDate');
    expect(() =>
      toDataValidationRule({
        condition: {
          type: 'ONE_OF_LIST',
          values: [
            {
              userEnteredValue: 'open',
              dropdownStyle: {
                foregroundColorStyle: { rgbColor: { red: 1 }, themeColor: 'TEXT' },
              },
            },
          ],
        },
      }),
    ).toThrow('exactly one of rgbColor or themeColor');
  });
});

describe('toEditors', () => {
  it('drops absent fields', () => {
    expect(toEditors({ users: ['a@example.com'] })).toEqual({ users: ['a@example.com'] });
  });

  it('carries groups and domain access', () => {
    expect(
      toEditors({
        users: ['a@example.com'],
        groups: ['finance@example.com'],
        domainUsersCanEdit: true,
      }),
    ).toEqual({
      users: ['a@example.com'],
      groups: ['finance@example.com'],
      domainUsersCanEdit: true,
    });
  });
});

describe('projectProtectedRange', () => {
  it('cleans nulls to undefined at every level', () => {
    expect(
      projectProtectedRange({
        protectedRangeId: 12,
        range: { sheetId: 0, startRowIndex: null, endRowIndex: 5 },
        namedRangeId: null,
        description: 'inputs only',
        warningOnly: null,
        requestingUserCanEdit: true,
        unprotectedRanges: [{ sheetId: 0, startColumnIndex: 1, endColumnIndex: 2 }],
        editors: { users: ['a@example.com'], groups: null, domainUsersCanEdit: null },
      }),
    ).toEqual({
      protectedRangeId: 12,
      range: {
        sheetId: 0,
        startRowIndex: undefined,
        endRowIndex: 5,
        startColumnIndex: undefined,
        endColumnIndex: undefined,
      },
      namedRangeId: undefined,
      description: 'inputs only',
      warningOnly: undefined,
      requestingUserCanEdit: true,
      unprotectedRanges: [
        {
          sheetId: 0,
          startRowIndex: undefined,
          endRowIndex: undefined,
          startColumnIndex: 1,
          endColumnIndex: 2,
        },
      ],
      editors: { users: ['a@example.com'], groups: undefined, domainUsersCanEdit: undefined },
    });
  });
});
