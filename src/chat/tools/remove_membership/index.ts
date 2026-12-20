import { chatOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const remove_membership = chatOperation({
  description:
    'Remove a member from a conversation, by email or by the users/{user} name from list_memberships. To leave a conversation, identify yourself the same way; the users/me alias is refused. Removing a Chat app is not promised: Google documents it only for the calling app.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/remove_membership',
  schema,
  handler,
});
