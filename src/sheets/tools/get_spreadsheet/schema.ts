import { z } from 'zod';

export const schema = {
  input: z.strictObject({
    spreadsheetId: z.string().describe('The ID of the spreadsheet to request.'),
    includeGridData: z.boolean().optional().describe('True if grid data should be returned.'),
    fields: z
      .array(z.string())
      .optional()
      .describe(
        "A field mask to specify which properties to return of the Spreadsheets API, see https://developers.google.com/workspace/sheets/api/guides/field-masks for more on how to use the field masks. IMPORTANT: Use hierarchical paths based on the response JSON structure of the Sheets API. - For example, to get the sheet title and ID, use 'sheets.properties.sheetId' and 'sheets.properties.title' instead of 'title,sheetId'. - Only include the fields you need. - To get tables, use: 'sheets.tables' or 'sheets.properties'. - To get sheet titles and IDs, use: 'sheets.properties.sheetId' and 'sheets.properties.title'.",
      ),
    ranges: z
      .array(z.string())
      .optional()
      .describe(
        'The [A1 notation or R1C1 notation](https://developers.google.com/workspace/sheets/api/guides/concepts) of the ranges to retrieve from the spreadsheet. If not specified, the entire spreadsheet is returned.',
      ),
    commentsIncluded: z
      .boolean()
      .optional()
      .describe(
        'If true, comments will be included in the response. By default, comments are not included.',
      ),
  }),
  // A protobuf Struct crosses the MCP wire as a plain JSON object, and the
  // Spreadsheet resource's keys are REST's, so `content` stays open. Google's
  // served output schema requires no member, so `content` is declared optional
  // to match it; the handler always returns it.
  output: z.object({
    content: z
      .record(z.string(), z.unknown())
      .optional()
      .describe(
        'The spreadsheet, in the JSON format of the Sheets API [`Spreadsheet`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets#Spreadsheet) resource.',
      ),
  }),
};
