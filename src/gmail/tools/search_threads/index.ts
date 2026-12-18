import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const search_threads = gmailOperation({
  description:
    'Search Gmail threads with up to five recent message previews per thread by default. Use get_thread for all messages and bodies.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/search_threads',
  schema,
  handler,
});
