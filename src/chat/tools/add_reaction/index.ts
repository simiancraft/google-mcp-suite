import { chatOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const add_reaction = chatOperation({
  description:
    'Add a Unicode emoji reaction to one message as the account, visible to the other members of its conversation.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
  source: 'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/add_reaction',
  schema,
  handler,
});
