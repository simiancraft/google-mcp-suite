import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const update_message_labels = gmailOperation({
  description:
    'Atomically add or remove labels on one message. Supply at least one label ID in addLabelIds or removeLabelIds. TRASH and SPAM are excluded. Returns the updated labels.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/update_message_labels',
  schema,
  handler,
});
