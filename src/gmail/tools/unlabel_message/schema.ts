import { z } from 'zod';

export const schema = {
  input: z.strictObject({
    messageId: z.string().describe('The id of the message to remove the labels from.'),
    labelIds: z.array(z.string()).describe('The ids of the labels to remove.'),
  }),
  output: z.object({}),
};
