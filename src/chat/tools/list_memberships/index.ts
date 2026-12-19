import { chatOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const list_memberships = chatOperation({
  description:
    'List memberships in one conversation. People come first and Chat apps on the final pages, so follow nextPageToken until it is absent to find apps. Names and emails appear only where Google shows them to the caller.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/list_memberships',
  schema,
  handler,
});
