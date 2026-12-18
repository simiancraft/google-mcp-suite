import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const list_file_revisions = driveOperation({
  description:
    'List revisions of a Drive file. If the file is missing, try search_files to locate it.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/list_file_revisions',
  schema,
  handler,
});
