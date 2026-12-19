import { chatOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const send_message = chatOperation({
  description:
    'Send a Markdown message to a conversation as the account, visible to its other members and able to notify them. Give threadId to reply in that thread, which fails when the thread is missing and works in named spaces only. Repeating the call sends another message. Cards are refused.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  source: 'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/send_message',
  schema,
  handler,
});
