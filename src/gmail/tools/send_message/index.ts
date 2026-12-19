import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const send_message = gmailOperation({
  description:
    'Send an existing draft as is or send a new email immediately. For a reply, use replyThreadId or replyToMessageId. Returns the message and thread IDs, a view URL if available, and labels for a sent draft.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  source: 'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/send_message',
  schema,
  handler,
});
