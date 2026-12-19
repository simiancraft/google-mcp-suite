import { chatOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const search_messages = chatOperation({
  description:
    'Search indexed Chat messages. Empty criteria search from the Unix epoch. REST filters are limited to 1000 characters and results can omit app messages and muted spaces.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/search_messages',
  schema,
  handler,
});
