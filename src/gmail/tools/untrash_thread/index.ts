import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const untrash_thread = gmailOperation({
  description:
    'Remove a thread from Trash. Add the INBOX label separately to move it to the Inbox.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/untrash_thread',
  schema,
  handler,
});
