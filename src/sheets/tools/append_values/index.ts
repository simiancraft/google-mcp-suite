import { sheetsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

// The reference page's description in full, one array entry per line: the
// page's words, in the Markdown Google's server sends for the same tool.
const description = [
  'Appends values to a spreadsheet.',
  '',
  'Corresponds to spreadsheets.values.append in the REST API:',
  'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/append',
  '',
  'Schema:',
  '- `spreadsheetId` (string, required): The ID of the spreadsheet to update.',
  '- `range` (string, required): The A1 notation or R1C1 notation of a range to search for a logical table of data. Values are appended after the last row of the table (e.g. `"Sheet1!A1"`).',
  '- `values` (array of arrays, required): 2D array of cell values to append.',
].join('\n');

export const append_values = sheetsOperation({
  description,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  source:
    'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/append_values',
  schema,
  handler,
});
