import { z } from 'zod';

/** A human or Chat app participating in a conversation. */
export const User = z.object({
  userId: z.string().optional().describe('Resource name users/{user}.'),
  displayName: z.string().optional().describe('Visible sender name.'),
  email: z.string().optional().describe('Human email address when visible.'),
  userType: z.enum(['HUMAN', 'APP']).optional().describe('Kind of Chat participant.'),
});
