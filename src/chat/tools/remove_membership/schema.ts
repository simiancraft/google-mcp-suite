import { z } from 'zod';

export const schema = {
  input: z.strictObject({
    conversationId: z.string().describe('Conversation resource name spaces/{space}.'),
    memberEmail: z
      .string()
      .optional()
      .describe(
        'Email address of the person to remove. Set exactly one of memberEmail or memberId.',
      ),
    memberId: z
      .string()
      .optional()
      .describe(
        'Member resource name users/{user} from list_memberships, for members without a visible email. users/me, users/app, and groups/{group} are refused.',
      ),
  }),
  output: z.object({}),
};
