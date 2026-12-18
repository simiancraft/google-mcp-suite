import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const apply_sensitive_message_label = gmailOperation({
  description: 'Apply Trash or Spam to one message. Returns an empty object on success.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/apply_sensitive_message_label',
  schema,
  handler,
});
