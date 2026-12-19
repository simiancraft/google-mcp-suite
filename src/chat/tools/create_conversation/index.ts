import { chatOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const create_conversation = chatOperation({
  description:
    'Create a conversation as the account: a named space when displayName is set, otherwise a direct message with one member or a group chat with 2 to 20. A direct message or group chat that already holds exactly the same people is returned instead of a new one. A named space is always new, so repeating the call makes a duplicate. The people named are added or invited and can be notified. historyOn is written in a second step, only on a named space or group chat this call created; when that step fails, for example because domain policy fixes history, the conversation still exists and the error names it. The history of a direct message is never written, since Google does not say whether one is new: with historyOn, a direct message that reports another state fails with FAILED_PRECONDITION, even when this call set it up. Confirm with the user before setting externalUserAllowed to true or giving historyOn.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/create_conversation',
  schema,
  handler,
});
