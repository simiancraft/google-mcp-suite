import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const unmark_message_spam = gmailOperation({
  description:
    'Unmark a message as spam. Add the INBOX label separately to return it to the inbox. Returns an empty object on success.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/unmark_message_spam',
  schema,
  handler,
});
