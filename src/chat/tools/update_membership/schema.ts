import { z } from 'zod';
import { Membership, Role } from '../../entities/Membership.js';

export const schema = {
  input: z.strictObject({
    conversationId: z.string().describe('Conversation resource name spaces/{space}.'),
    memberEmail: z.string().describe('Email address of the member whose role changes.'),
    role: Role.describe(
      'New role. MANAGER is the Space Owner, with full administrative permissions; use ASSISTANT_MANAGER when asked to make someone a "manager" or "space manager".',
    ),
  }),
  output: Membership,
};
