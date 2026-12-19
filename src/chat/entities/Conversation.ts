import { z } from 'zod';

/** A Chat conversation: a named space, a group chat, or a direct message. */
export const Conversation = z.object({
  conversationId: z.string().optional().describe('Resource name spaces/{space}.'),
  displayName: z
    .string()
    .optional()
    .describe(
      'The space name for a named space. Direct messages and unnamed group chats usually carry none.',
    ),
  conversationType: z
    .enum(['NAMED_SPACE', 'GROUP_CHAT', 'DIRECT_MESSAGE'])
    .optional()
    .describe(
      'NAMED_SPACE is a named space, GROUP_CHAT is a group chat between 3 or more people, and DIRECT_MESSAGE is a direct message between two humans or a human and a Chat app.',
    ),
  lastActiveTimestamp: z
    .string()
    .optional()
    .describe('Last active time of the conversation, an RFC 3339 timestamp.'),
});
