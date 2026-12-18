import { z } from 'zod';

export const schema = {
  input: z.strictObject({
    threadId: z.string().describe('The ID of the thread to move to Trash.'),
  }),
  output: z.object({}),
};
