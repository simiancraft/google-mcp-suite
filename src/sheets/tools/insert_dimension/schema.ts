import { z } from 'zod';
import { Dimension } from '../../entities/Dimension.js';

// A protobuf Struct crosses the MCP wire as a plain JSON object; its keys are
// the REST response's.
const struct = z.record(z.string(), z.unknown());

export const schema = {
  input: z.strictObject({
    spreadsheetId: z.string().describe('The ID of the spreadsheet to update.'),
    sheetId: z.number().int().describe('The ID of the sheet to insert into.'),
    dimension: Dimension.describe(
      'The dimension to insert. ROWS operates on the rows of a sheet; COLUMNS operates on the columns of a sheet.',
    ),
    startIndex: z
      .number()
      .int()
      .min(0)
      .describe('The 0-based start index of the insertion (inclusive).'),
    endIndex: z
      .number()
      .int()
      .min(0)
      .describe(
        'The 0-based end index of the insertion (exclusive). Must be greater than startIndex; the count inserted is endIndex - startIndex.',
      ),
    inheritFromBefore: z
      .boolean()
      .optional()
      .describe(
        'Whether dimension properties should be extended from the dimensions before or after the newly inserted dimensions. True to inherit from the dimensions before (in which case the start index must be greater than 0), and false to inherit from the dimensions after.',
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
        'The spreadsheets.batchUpdate response, in the JSON format of the Sheets API: https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate#response-body An insert has an empty reply, so replies holds one empty object.',
      ),
  }),
};
