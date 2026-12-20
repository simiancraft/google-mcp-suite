import { sheetsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const update_spreadsheet = sheetsOperation({
  description:
    'Applies one or more updates to the spreadsheet. Corresponds to spreadsheets.batchUpdate in the REST API. ' +
    'The requests are applied in order and atomically, and replies come back in request order. ' +
    'A batch can delete content, and repeating it can apply its changes again; after a timeout or server error, read the spreadsheet before resending.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  source:
    'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/update_spreadsheet',
  schema,
  handler,
});
