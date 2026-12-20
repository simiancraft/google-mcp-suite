import { sheetsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

// The reference page's description in full, one array entry per line: the
// page's words, in the Markdown Google's server sends for the same tool.
const description = [
  'Clears one or more ranges of values from a spreadsheet.',
  '',
  'Corresponds to spreadsheets.values.batchClear in the REST API:',
  'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchClear',
  '',
  'Schema:',
  '- `spreadsheetId` (string, required): The ID of the spreadsheet to update.',
  '- `ranges` (array of strings, required): The ranges to clear, in A1 notation or R1C1 notation (e.g. `["Sheet1!A1:B10", "Sheet1!D1:E10"]`).',
].join('\n');

/**
 * The hints are Google's published ones: the page marks the tool neither
 * destructive nor idempotent, although a clear removes values and repeats to
 * the same state. `rest_batch_clear_values` carries the rubric's hints.
 */
export const batch_clear_values = sheetsOperation({
  description,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  source:
    'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/batch_clear_values',
  schema,
  handler,
});
