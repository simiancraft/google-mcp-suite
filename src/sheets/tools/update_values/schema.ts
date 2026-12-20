import { z } from 'zod';
import { CellValue } from '../../entities/CellValue.js';

// A protobuf Struct crosses the MCP wire as a plain JSON object; its keys are
// the REST response's.
const struct = z.record(z.string(), z.unknown());

export const schema = {
  input: z.strictObject({
    spreadsheetId: z.string().describe('The ID of the spreadsheet to update.'),
    range: z.string().describe('The A1 notation of the values to update.'),
    values: z
      .array(z.array(CellValue))
      .describe(
        'The data that was read or to be written. This is an array of arrays, the outer array representing all the data and each inner array representing a row. Each item in the inner array corresponds with one cell. Supported value types are: bool, string, and double. Null values will be skipped. To set a cell to an empty value, set the string value to an empty string. This server stores each value as given (valueInputOption RAW), so a string is never parsed and one starting with = stays text; write formulas with update_formulas.',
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
