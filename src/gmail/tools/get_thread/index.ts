import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const get_thread = gmailOperation({
  description:
    'Get a thread by ID with plain text and attachment details by default. Use FULL_CONTENT for HTML.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/get_thread',
  schema,
  handler,
});
