import { chatOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const mark_as_read = chatOperation({
  description:
    'Mark conversations and threads read for the account, up to 10 of each per call. Items are processed independently and the call is not atomic: failures come back keyed by zero-based index, and both maps are empty when everything succeeded. A conversation is marked read through its newest top-level message only; thread replies have their own read state, so pass threadIds for them. A thread is marked read at its newest listed message, and fails without a write when that message cannot be listed.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/mark_as_read',
  schema,
  handler,
});
