import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const add_comment_reply = driveOperation({
  description: 'Post a plain-text reply to a comment thread in a Drive file.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  source:
    'https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/add_comment_reply',
  schema,
  handler,
});
