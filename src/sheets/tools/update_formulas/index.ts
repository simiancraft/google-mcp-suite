import { sheetsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

// The reference page's description in full, one array entry per line: the
// page's words, in the Markdown Google's server sends for the same tool.
const description = [
  'Sets formulas in a range of a spreadsheet.',
  '',
  'Corresponds to spreadsheets.values.update in the REST API:',
  'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/update',
  '',
  'Schema:',
  '- `spreadsheetId` (string, required): The ID of the spreadsheet to update.',
  '- `range` (string, required): The A1 notation of the range to update formulas in (e.g. `"Sheet1!C1:C2"`).',
  '- `formulas` (array of arrays, required): 2D array of formula strings (e.g. `[["=A1+B1"], ["=A2+B2"]]`).',
].join('\n');

export const update_formulas = sheetsOperation({
  description,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  source:
    'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/update_formulas',
  schema,
  handler,
});
