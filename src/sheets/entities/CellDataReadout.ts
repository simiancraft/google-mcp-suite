import { z } from 'zod';
import { CellFormat } from './CellFormat.js';
import { DataValidationRuleReadout } from './DataValidationRuleReadout.js';
import { ExtendedValueReadout } from './ExtendedValueReadout.js';
import { NumberFormat } from './NumberFormat.js';
import { TextFormat } from './TextFormat.js';
import { TextFormatRun } from './TextFormatRun.js';

/**
 * A cell's format as read back: the curated `CellFormat` subset, with the
 * number format type optional so an unrecognized upstream type drops the
 * type and keeps the pattern.
 */
const CellFormatReadout = CellFormat.extend({
  numberFormat: NumberFormat.extend({
    type: NumberFormat.shape.type.optional().describe('The type of the number format.'),
  })
    .optional()
    .describe('How the cell value renders as a number, date, currency, or percent.'),
  textFormat: TextFormat.optional().describe("The format of the cell's text."),
});

export type CellFormatReadout = z.infer<typeof CellFormatReadout>;

/**
 * One cell as a grid read returns it: its entered and effective values, the
 * value as shown, its note, hyperlink, and data validation rule, and its
 * entered and effective formats plus rich text runs. A curated projection
 * of the REST `CellData` and the read-side twin of the writable `CellData`:
 * pivot tables, chip runs, and data-source fields are not carried, and the
 * formats are bounded to the `CellFormat` subset (no borders, padding,
 * rotation, direction, hyperlink display, or color alpha). An empty cell is
 * an empty object, so a cell's position in its row always holds.
 *
 * @see https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/cells#CellData
 */
export const CellDataReadout = z.object({
  userEnteredValue: ExtendedValueReadout.optional().describe(
    'The value the user entered in the cell, such as 1234, a string, or a formula; dates, times, and datetimes are doubles in serial number format.',
  ),
  effectiveValue: ExtendedValueReadout.optional().describe(
    'The effective value of the cell: the calculated value for a formula (an errorValue when it fails), and the entered value for a literal. This field is read-only.',
  ),
  formattedValue: z
    .string()
    .optional()
    .describe(
      "The formatted value of the cell, as it's shown to the user. This field is read-only.",
    ),
  note: z.string().optional().describe('Any note on the cell.'),
  hyperlink: z
    .string()
    .optional()
    .describe(
      'A hyperlink this cell points to, if any; absent when the cell contains multiple hyperlinks, which textFormatRuns carries per run. This field is read-only.',
    ),
  dataValidation: DataValidationRuleReadout.optional().describe(
    'The data validation rule on the cell, if any.',
  ),
  userEnteredFormat: CellFormatReadout.optional().describe(
    'The format the user entered for the cell.',
  ),
  effectiveFormat: CellFormatReadout.optional().describe(
    'The effective format being used by the cell, including the results of conditional formatting and, for a formula, the computed number format; absent when it is the default format. This field is read-only.',
  ),
  textFormatRuns: z
    .array(TextFormatRun)
    .optional()
    .describe(
      "Runs of rich text applied to subsections of the cell's string value, in order; each run starts at its index and continues until the next run, inheriting the cell's format unless changed.",
    ),
});

export type CellDataReadout = z.infer<typeof CellDataReadout>;
