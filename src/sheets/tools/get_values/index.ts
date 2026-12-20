import { sheetsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

// The reference page's description in full, one array entry per line: the
// page's words, in the Markdown Google's server sends for the same tool.
const description = [
  'Returns a range of values from a spreadsheet.',
  '',
  'Corresponds to spreadsheets.values.get in the REST API:',
  'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/get',
  '',
  'Schema:',
  '- `spreadsheetId` (string, required): The ID of the spreadsheet to retrieve data from.',
  '- `range` (string, required): The A1 notation or R1C1 notation of the range to retrieve values from (e.g. `"Sheet1!A1:B10"`).',
].join('\n');

export const get_values = sheetsOperation({
  description,
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
  source: 'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/get_values',
  schema,
  handler,
});
