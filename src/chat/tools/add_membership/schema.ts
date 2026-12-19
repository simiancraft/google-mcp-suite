import { z } from 'zod';
import { Membership } from '../../entities/Membership.js';

export const schema = {
  input: z.strictObject({
    conversationId: z.string().describe('Conversation resource name spaces/{space}.'),
    memberEmail: z
      .string()
      .optional()
      .describe(
        'Email address of the person to add. Set exactly one of memberEmail or groupEmail.',
      ),
    groupEmail: z
      .string()
      .optional()
      .describe(
        'Email address of a Google Group to add to a named space. Always refused here: the group cannot be resolved from its email.',
      ),
  }),
  output: Membership,
};
