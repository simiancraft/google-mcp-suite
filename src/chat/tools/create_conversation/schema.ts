import { z } from 'zod';
import { Conversation } from '../../entities/Conversation.js';

export const schema = {
  input: z.strictObject({
    displayName: z
      .string()
      .optional()
      .describe(
        'Display name of the conversation, 1 to 128 characters. Set it to create a named space; leave it out to create or find a direct message or group chat from members. An empty string is refused. At least one of displayName or members is required.',
      ),
    members: z
      .array(z.string())
      .optional()
      .describe(
        "Email addresses of the people to add, excluding the caller, at most 20 unique. The account's own address is left out if it is listed, before the members are counted. Case never sets two addresses apart, and neither do the dots in a gmail.com address; on any other domain dots do. Without displayName, one member makes a direct message and 2 to 20 make a group chat; with displayName they are the named space's initial members. In a Workspace organization, people outside it join only a named space with externalUserAllowed true, and only where domain policy allows; otherwise Google leaves them out without an error. Add more people afterwards with add_membership.",
      ),
    description: z
      .string()
      .optional()
      .describe(
        'Description of the named space, at most 4,096 characters. Only with displayName; any value, an empty string included, is refused for a direct message or group chat.',
      ),
    externalUserAllowed: z
      .boolean()
      .optional()
      .describe(
        "Whether the new named space allows people outside the caller's organization. Defaults to false. Only with displayName; either value is refused for a direct message or group chat. It is not sent for a consumer (gmail.com) account, whose spaces admit any Chat user. Setting this to true always requires the user's confirmation first.",
      ),
    historyOn: z
      .boolean()
      .optional()
      .describe(
        "Message history for the new conversation: true turns it on (HISTORY_ON), false turns it off (HISTORY_OFF). Omit it to keep the default. It is written only on a named space or group chat this call creates. A direct message is never changed, because Google does not say whether one is new: it is returned when it already reports the requested state. A direct message or existing group chat that reports a different state fails with FAILED_PRECONDITION and is not changed. Setting either value always requires the user's confirmation first.",
      ),
  }),
  output: Conversation,
};
