import { sheetsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

// The reference page's description in full, one array entry per line: the
// page's words, in the Markdown Google's server sends for the same tool.
const description = [
  'Returns the spreadsheet content for the given spreadsheet.',
  'Returns titles, sheet names, grid properties, and other metadata for the given spreadsheet ID. Also returns full grid data if requested.',
  '',
  'Corresponds to spreadsheets.get in the REST API:',
  'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/get',
  '',
  'Schema:',
  '- `spreadsheetId` (string, required): The ID of the spreadsheet to request.',
  '- `includeGridData` (boolean, optional): True if grid data should be returned. Defaults to false.',
  '- `fields` (array of strings, optional): Field masks specifying which properties to return (e.g. `["sheets.properties.sheetId", "sheets.properties.title"]`).',
  '- `commentsIncluded` (boolean, optional): If true, comments will be included in the response. Defaults to false.',
  '- `ranges` (array of strings, optional): The A1 or R1C1 ranges to retrieve from the spreadsheet. If not specified, the entire spreadsheet is returned.',
].join('\n');

export const get_spreadsheet = sheetsOperation({
  description,
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
  source:
    'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/get_spreadsheet',
  schema,
  handler,
});
