import { z } from 'zod';
import { CellValue } from '../../entities/CellValue.js';

// A protobuf Struct crosses the MCP wire as a plain JSON object; its keys are
// the REST response's.
const struct = z.record(z.string(), z.unknown());

export const schema = {
  input: z.strictObject({
    spreadsheetId: z.string().describe('The ID of the spreadsheet to update.'),
    range: z
      .string()
      .describe(
        'The A1 notation or R1C1 notation of a range to search for a logical table of data. Values are appended after the last row of the table.',
      ),
    values: z
      .array(z.array(CellValue))
      .describe(
        'The values to append. This is an array of arrays, the outer array representing all the data and each inner array representing a row. This server stores each value as given (valueInputOption RAW), so a string is never parsed and one starting with = stays text; append formulas or text to be parsed as typed with rest_append_values.',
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
        'The spreadsheets.values.append response, in the JSON format of the Sheets API: https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/append#response-body Its tableRange is the table the search found, before the append, and its updates names the range and counts of the cells written.',
      ),
  }),
};
