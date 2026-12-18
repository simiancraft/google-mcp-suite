import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const reply = gmailOperation({
  description:
    'Send a threaded reply to the sender or reply to all. Use get_thread to find the latest message ID. Supply body, htmlBody, or both. Returns the sent message ID, thread ID, and view URL when available.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  source: 'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/reply',
  schema,
  handler,
});
