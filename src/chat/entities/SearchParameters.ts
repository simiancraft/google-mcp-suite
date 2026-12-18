import { z } from 'zod';

/** Criteria for searching the calling user's Chat messages. */
export const SearchParameters = z.strictObject({
  keywords: z.array(z.string()).optional().describe('Literal search terms.'),
  conversationId: z.string().optional().describe('Limit to spaces/{space}.'),
  sender: z.string().optional().describe('Sender email or users/{user} resource name.'),
  isUnread: z.boolean().optional().describe('Require unread messages when true.'),
  hasLink: z.boolean().optional().describe('Require a URL when true.'),
  startTime: z.string().optional().describe('Created after this ISO 8601 timestamp.'),
  endTime: z.string().optional().describe('Created before this ISO 8601 timestamp.'),
  mentionsMe: z
    .boolean()
    .optional()
    .describe('Require an explicit mention of the caller when true.'),
  spaceDisplayNames: z
    .array(z.string())
    .optional()
    .describe('Partial space names, limited to the top five matches.'),
  conversationTypes: z
    .array(z.enum(['NAMED_SPACE', 'DIRECT_MESSAGE', 'GROUP_CHAT']))
    .optional()
    .describe('Include any of these conversation types.'),
  hasAttachment: z.boolean().optional().describe('Require an attachment when true.'),
});
