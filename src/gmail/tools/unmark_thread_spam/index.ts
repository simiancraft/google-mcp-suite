import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const unmark_thread_spam = gmailOperation({
  description:
    'Remove the SPAM label from all messages in a thread without restoring them to the Inbox. Returns an empty object on success.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/unmark_thread_spam',
  schema,
  handler,
});
