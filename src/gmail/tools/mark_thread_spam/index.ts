import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const mark_thread_spam = gmailOperation({
  description: 'Mark all current messages in a thread as spam. Returns an empty object on success.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/mark_thread_spam',
  schema,
  handler,
});
