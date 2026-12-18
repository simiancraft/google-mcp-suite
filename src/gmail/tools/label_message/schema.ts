import { z } from 'zod';

export const schema = {
  input: z.strictObject({
    messageId: z.string().describe('The id of the message to add the labels to.'),
    labelIds: z.array(z.string()).describe('The ids of the labels to add.'),
  }),
  output: z.object({}),
};
