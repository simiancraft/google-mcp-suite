import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const create_filter = gmailOperation({
  description: 'Create a filter to apply label actions to matching incoming messages.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/create_filter',
  schema,
  handler,
});
