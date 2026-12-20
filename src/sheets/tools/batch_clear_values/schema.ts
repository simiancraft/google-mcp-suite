import { z } from 'zod';

// A protobuf Struct crosses the MCP wire as a plain JSON object; its keys are
// the REST response's.
const struct = z.record(z.string(), z.unknown());

export const schema = {
  input: z.strictObject({
    spreadsheetId: z.string().describe('The ID of the spreadsheet to update.'),
    ranges: z.array(z.string()).describe('The ranges to clear, in A1 notation or R1C1 notation.'),
  }),
  // Google's served output schema requires no member, so `content` is declared
  // optional to match it; the handler always returns it. Google's page adds
  // "plus a `status` field". REST returns none and the page gives it no type
  // or values, so it is omitted, not invented.
  output: z.object({
    content: struct
      .optional()
      .describe(
        'The spreadsheets.values.batchClear response, in the JSON format of the Sheets API: https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchClear#response-body Its clearedRanges are the ranges that were cleared, in A1 notation; for an unbounded request, the actual extents that were cleared.',
      ),
  }),
};
