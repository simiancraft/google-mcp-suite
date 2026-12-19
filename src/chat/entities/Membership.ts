import { z } from 'zod';
import { User } from './User.js';

/** A person's, Chat app's, or Google Group's membership in a Chat conversation. */
export const Membership = z.object({
  member: User.optional().describe('The user or Chat app that is a member.'),
  state: z
    .enum(['JOINED', 'INVITED'])
    .optional()
    .describe('JOINED members belong to the space; INVITED members have not joined yet.'),
  role: z
    .enum(['MEMBER', 'MANAGER', 'ASSISTANT_MANAGER'])
    .optional()
    .describe(
      'MANAGER is the Space Owner in the Chat UI, ASSISTANT_MANAGER is the Space Manager, and MEMBER is a Member.',
    ),
  groupId: z
    .string()
    .optional()
    .describe('Resource name groups/{group} when the membership is a Google Group.'),
});
