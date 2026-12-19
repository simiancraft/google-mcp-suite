import { chatOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const add_membership = chatOperation({
  description:
    'Add a person to a conversation by email. A person who does not accept additions automatically is invited instead (state INVITED) and must accept before joining. Adding a Google Group by groupEmail is refused.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/add_membership',
  schema,
  handler,
});
