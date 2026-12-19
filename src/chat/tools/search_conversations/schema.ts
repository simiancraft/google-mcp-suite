import { z } from 'zod';
import { Conversation } from '../../entities/Conversation.js';

export const schema = {
  input: z.strictObject({
    spaceNameQuery: z
      .string()
      .optional()
      .describe(
        "Text to find within conversation display names, as a case-insensitive substring. Without participants only named spaces are searched, so a person's name here never finds a direct message with them; give their email address in participants instead. With participants this further filters the matched conversations by display name.",
      ),
    pageSize: z
      .int()
      .optional()
      .describe(
        'Maximum conversations, default 20, capped at 1000. A page can hold fewer, or none, and still have a nextPageToken.',
      ),
    pageToken: z
      .string()
      .optional()
      .describe(
        'Token from the previous search_conversations page; keep spaceNameQuery and participants identical to the call that returned it.',
      ),
    participants: z
      .array(z.string())
      .optional()
      .describe(
        'Email addresses of the participants, excluding the caller. One finds the direct message with that person; several find group chats containing all of them. Named spaces are not returned when this is set.',
      ),
    discoverableSpaces: z
      .boolean()
      .optional()
      .describe(
        'Field in development; do not set unless explicitly instructed. Refused when true: this server cannot search spaces the caller has not joined. Mutually exclusive with pendingInvites and participants.',
      ),
    pendingInvites: z
      .boolean()
      .optional()
      .describe(
        "Field in development; do not set unless explicitly instructed. Refused when true: this server cannot list the caller's pending invitations. Mutually exclusive with discoverableSpaces and participants.",
      ),
  }),
  output: z.object({
    conversations: z.array(Conversation).describe('Conversations that match the search.'),
    nextPageToken: z
      .string()
      .optional()
      .describe(
        'Pass as pageToken to continue, even after an empty page; absent on the last page.',
      ),
  }),
};
