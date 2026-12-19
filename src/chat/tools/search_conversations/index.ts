import { chatOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const search_conversations = chatOperation({
  description:
    'Find conversations the account has joined, to get their conversation IDs; this searches conversation names and members, not message text. With no participants it lists named spaces whose display name contains spaceNameQuery (every joined named space when omitted). One participant email finds the direct message with that person; several find group chats that include all of them, which reads the membership of each group chat on the page and matches only people whose email Google shows to the account. An empty page with a nextPageToken is not the end, so keep paging. Direct messages and group chats with no messages yet are not found, and those conversations usually carry no display name for spaceNameQuery to match. discoverableSpaces and pendingInvites are refused.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/search_conversations',
  schema,
  handler,
});
