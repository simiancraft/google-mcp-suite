import { chatOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const mark_as_unread = chatOperation({
  description:
    'Mark one conversation or one thread unread for the account from lastReadTime, so later messages become unread. The current read state is fetched first and lastReadTime is written only when it is earlier; an equal or later time changes nothing and still succeeds. The fetch and the write are separate requests, not an atomic compare, so a read state that changes between them is overwritten. Refused when Google reports no current lastReadTime, and for a thread when lastReadTime is before 1970.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/mark_as_unread',
  schema,
  handler,
});
