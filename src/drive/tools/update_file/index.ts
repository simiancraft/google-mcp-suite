import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const update_file = driveOperation({
  description:
    'Update Drive file metadata, move a file, or lock or unlock its content. Use search_files ' +
    'to find the destination folder. Only change properties created by another app on request.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  source: 'https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/update_file',
  schema,
  handler,
});
