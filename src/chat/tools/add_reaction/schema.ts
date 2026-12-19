import { z } from 'zod';

export const schema = {
  input: z.strictObject({
    messageId: z.string().describe('Message resource name spaces/{space}/messages/{message}.'),
    emoji: z.string().min(1).describe('Unicode string of the emoji to add.'),
  }),
  output: z.object({}),
};
