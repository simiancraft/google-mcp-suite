import { z } from 'zod';

export const schema = {
  input: z.strictObject({
    messageId: z.string().describe('The ID of the message to remove from Trash.'),
  }),
  output: z.object({}),
};
