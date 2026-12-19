import { chatOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const get_notification_settings = chatOperation({
  description:
    "Get the account's notification frequency and mute state for one conversation (a named space, group chat, or direct message). MUTED suppresses all notifications regardless of the frequency. Reading a thread's follow state by threadId is refused.",
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/get_notification_settings',
  schema,
  handler,
});
