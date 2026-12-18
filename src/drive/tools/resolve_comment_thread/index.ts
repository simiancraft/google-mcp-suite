import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const resolve_comment_thread = driveOperation({
  description: 'Resolve or reopen a comment thread in a Drive file.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  source:
    'https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/resolve_comment_thread',
  schema,
  handler,
});
