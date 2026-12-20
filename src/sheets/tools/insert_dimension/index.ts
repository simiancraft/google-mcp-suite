import { sheetsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

// The reference page's description in full, one array entry per line: the
// page's words, in the Markdown Google's server sends for the same tool.
const description = [
  'Inserts rows or columns in a sheet at a particular index.',
  '',
  'Corresponds to an InsertDimensionRequest in the spreadsheets.batchUpdate REST API:',
  'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/request',
  '',
  'Schema:',
  '- `spreadsheetId` (string, required): The ID of the spreadsheet to update.',
  '- `sheetId` (integer, required): The ID of the sheet to insert into.',
  '- `dimension` (string, required): `"ROWS"` or `"COLUMNS"`.',
  '- `startIndex` (integer, required): The 0-based start index of the insertion (inclusive).',
  '- `endIndex` (integer, required): The 0-based end index of the insertion (exclusive).',
  '- `inheritFromBefore` (boolean, optional): Whether dimension properties should be extended from the dimensions before (`true`) or after (`false`).',
].join('\n');

export const insert_dimension = sheetsOperation({
  description,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  source:
    'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/insert_dimension',
  schema,
  handler,
});
