import { chatOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const list_messages = chatOperation({
  description: 'List messages in one conversation, newest first, excluding private messages.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/list_messages',
  schema,
  handler,
});
