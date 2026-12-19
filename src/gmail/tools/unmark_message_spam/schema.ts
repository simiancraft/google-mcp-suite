import { z } from 'zod';

export const schema = {
  input: z.strictObject({
    messageId: z.string().describe('The ID of the message to unmark as spam.'),
  }),
  output: z.object({}),
};
