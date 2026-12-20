import { z } from 'zod';

// A protobuf Struct crosses the MCP wire as a plain JSON object; its keys are
// the REST response's.
const struct = z.record(z.string(), z.unknown());

// The page's three cell forms. Google's served schema leaves a cell untyped;
// REST would accept any typed entry under USER_ENTERED, so the page's rule is
// enforced here, where a literal is refused and sent to update_values instead.
const formula = z
  .union([
    z.string().regex(/^=/, 'Expected a formula string starting with =.'),
    z.literal(''),
    z.null(),
  ])
  .describe(
    'One cell: a formula string starting with =, an empty string to clear the cell, or null to skip it.',
  );

export const schema = {
  input: z.strictObject({
    spreadsheetId: z.string().describe('The ID of the spreadsheet to update.'),
    range: z.string().describe('The A1 notation of the range to update formulas in.'),
    formulas: z
      .array(z.array(formula))
      .describe(
        'The formulas to write. This is a 2D array of arrays, the outer array representing all the rows and each inner array representing a row of cells. Each cell value should be a formula string starting with `=` (for example, `"=A1+B1"`). Null values will be skipped. To clear a cell, set its string value to an empty string.',
      ),
  }),
  // Google's served output schema requires no member, so `content` is declared
  // optional to match it; the handler always returns it. Google's page adds
  // "plus a `status` field". REST returns none and the page gives it no type
  // or values, so it is omitted, not invented.
  output: z.object({
    content: struct
      .optional()
      .describe(
        'The spreadsheets.values.update response, in the JSON format of the Sheets API: https://developers.google.com/workspace/sheets/api/reference/rest/v4/UpdateValuesResponse',
      ),
  }),
};
