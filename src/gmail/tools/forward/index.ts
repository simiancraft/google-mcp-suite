import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const forward = gmailOperation({
  description:
    'Forward a message from get_thread with its attachments. Optionally prepend plain or HTML comments, add files, and include the Gmail web signature. Returns the sent and original message IDs, thread ID, and view URL when available.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  source: 'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/forward',
  schema,
  handler,
});
