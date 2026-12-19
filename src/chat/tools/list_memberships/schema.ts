import { z } from 'zod';
import { Membership } from '../../entities/Membership.js';

export const schema = {
  input: z.strictObject({
    conversationId: z.string().describe('Conversation resource name spaces/{space}.'),
    pageSize: z
      .int()
      .optional()
      .describe('Maximum memberships, default 20 (also for non-positive values), capped at 50.'),
    pageToken: z.string().optional().describe('Token from the previous list_memberships page.'),
    membershipFilter: z
      .enum(['JOINED_ONLY', 'JOINED_AND_INVITED'])
      .optional()
      .describe('Subset to return; only JOINED memberships when omitted.'),
    includeGroups: z
      .boolean()
      .optional()
      .describe(
        'Field in development; do not set unless explicitly instructed. When true, Google Group memberships are returned in groupMemberships.',
      ),
  }),
  output: z.object({
    memberships: z
      .array(Membership)
      .describe('Human memberships first; Chat app memberships arrive on the final pages.'),
    nextPageToken: z
      .string()
      .optional()
      .describe(
        'Pass as pageToken to continue, even after an empty page; absent on the last page.',
      ),
    groupMemberships: z
      .array(
        z.object({
          groupId: z.string().optional().describe('Resource name groups/{group}.'),
          state: Membership.shape.state,
        }),
      )
      .optional()
      .describe('Google Group memberships; present only when includeGroups is true.'),
  }),
};
