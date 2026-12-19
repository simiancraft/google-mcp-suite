import { chatOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const update_membership = chatOperation({
  description:
    "Change one member's role in a conversation, addressed by email. MANAGER is the Space Owner in the Chat UI, ASSISTANT_MANAGER is the Space Manager, and MEMBER is a Member.",
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/update_membership',
  schema,
  handler,
});
