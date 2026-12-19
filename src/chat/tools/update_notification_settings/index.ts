import { chatOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const update_notification_settings = chatOperation({
  description:
    "Change the account's notification frequency, mute state, or both for one conversation (a named space, group chat, or direct message); a setting left out keeps its value. MUTED suppresses all notifications regardless of the frequency. FOR_YOU is rejected in a 1:1 direct message. Following or unfollowing a thread (threadId with followState) is refused.",
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/update_notification_settings',
  schema,
  handler,
});
