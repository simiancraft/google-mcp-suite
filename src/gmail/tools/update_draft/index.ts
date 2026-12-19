import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const update_draft = gmailOperation({
  description:
    'Update a draft by ID. Empty recipients and subject preserve existing values. Replacing one body format clears the other. Omitted attachments remove files. Keep Drive links outside quoted history to retain Drive files.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/update_draft',
  schema,
  handler,
});
