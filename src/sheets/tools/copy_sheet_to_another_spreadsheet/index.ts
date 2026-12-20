import { sheetsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

// The reference page's description in full, one array entry per line: the
// page's words, in the Markdown Google's server sends for the same tool.
const description = [
  'Copies a single sheet from a spreadsheet to another spreadsheet.',
  '',
  'Corresponds to spreadsheets.sheets.copyTo in the REST API:',
  'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.sheets/copyTo',
  '',
  'Schema:',
  '- `spreadsheetId` (string, required): The ID of the spreadsheet containing the sheet to copy.',
  '- `sheetId` (integer, required): The ID of the sheet to copy.',
  '- `destinationSpreadsheetId` (string, required): The ID of the spreadsheet to copy the sheet to.',
].join('\n');

export const copy_sheet_to_another_spreadsheet = sheetsOperation({
  description,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  source:
    'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/copy_sheet_to_another_spreadsheet',
  schema,
  handler,
});
