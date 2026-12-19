import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const trash_thread = gmailOperation({
  description:
    'Move all current messages in a thread to Trash, even if it contains only one message.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/trash_thread',
  schema,
  handler,
});
