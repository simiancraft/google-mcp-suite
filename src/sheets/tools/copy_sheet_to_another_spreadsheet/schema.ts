import { z } from 'zod';

// A protobuf Struct crosses the MCP wire as a plain JSON object; its keys are
// the REST response's.
const struct = z.record(z.string(), z.unknown());

export const schema = {
  input: z.strictObject({
    spreadsheetId: z.string().describe('The ID of the spreadsheet containing the sheet to copy.'),
    sheetId: z.number().int().describe('The ID of the sheet to copy.'),
    destinationSpreadsheetId: z
      .string()
      .describe('The ID of the spreadsheet to copy the sheet to.'),
  }),
  // Google's served output schema requires no member, so `content` is declared
  // optional to match it; the handler always returns it. Google's page adds
  // "plus a `status` field". REST returns none and the page gives it no type
  // or values, so it is omitted, not invented.
  output: z.object({
    content: struct
      .optional()
      .describe(
        'The properties of the newly created sheet, in the JSON format of the Sheets API SheetProperties: https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/sheets#SheetProperties Its sheetId is the new sheet in the destination spreadsheet.',
      ),
  }),
};
