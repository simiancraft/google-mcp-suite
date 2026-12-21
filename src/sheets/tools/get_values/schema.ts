import { z } from 'zod';
import { CellValue } from '../../entities/CellValue.js';

export const schema = {
  input: z.strictObject({
    spreadsheetId: z.string().describe('The ID of the spreadsheet to retrieve data from.'),
    range: z
      .string()
      .describe('The A1 notation or R1C1 notation of the range to retrieve values from.'),
  }),
  // Google's served output schema requires no member, and REST omits `values`
  // entirely for an empty range, so both are optional. The page's ValueRange
  // carries no majorDimension; the read is always by row.
  output: z.object({
    range: z.string().optional().describe('The range the values cover, in A1 notation.'),
    values: z
      .array(z.array(CellValue))
      .optional()
      .describe(
        'The data that was read. This is an array of arrays, the outer array representing all the data and each inner array representing a row. Each item in the inner array corresponds with one cell. Empty trailing rows and columns will not be included.',
      ),
  }),
};
