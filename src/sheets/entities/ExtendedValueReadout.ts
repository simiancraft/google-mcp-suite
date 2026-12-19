import { z } from 'zod';

/**
 * The kinds of value a cell can hold, as read back: at most one of the five
 * fields is set, and an empty value is a cell with no data. The read-side
 * twin of `ExtendedValue`, kept separate so the read-only errorValue never
 * becomes writable; with it, a failed formula is distinguishable from an
 * empty cell.
 *
 * @see https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/other#ExtendedValue
 */
export const ExtendedValueReadout = z.object({
  stringValue: z
    .string()
    .optional()
    .describe('A string value; leading single quotes are not included.'),
  numberValue: z
    .number()
    .optional()
    .describe(
      'A double value; dates, times, and datetimes are represented as doubles in serial number format.',
    ),
  boolValue: z.boolean().optional().describe('A boolean value.'),
  formulaValue: z.string().optional().describe('A formula.'),
  errorValue: z
    .object({
      type: z
        .enum([
          'ERROR',
          'NULL_VALUE',
          'DIVIDE_BY_ZERO',
          'VALUE',
          'REF',
          'NAME',
          'NUM',
          'N_A',
          'LOADING',
        ])
        .optional()
        .describe(
          'The type of error: ERROR is #ERROR!, NULL_VALUE is #NULL!, DIVIDE_BY_ZERO is #DIV/0, VALUE is #VALUE!, REF is #REF!, NAME is #NAME?, NUM is #NUM!, N_A is #N/A, and LOADING is the Loading... state.',
        ),
      message: z
        .string()
        .optional()
        .describe("A message with more information about the error, in the spreadsheet's locale."),
    })
    .optional()
    .describe('An error in the cell. This field is read-only.'),
});

export type ExtendedValueReadout = z.infer<typeof ExtendedValueReadout>;
