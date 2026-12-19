import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const trash_message = gmailOperation({
  description: 'Move one message within a thread to Trash. Use trash_thread for a whole thread.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/trash_message',
  schema,
  handler,
});
