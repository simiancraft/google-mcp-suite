import { z } from 'zod';
import { LabelOption } from '../../entities/LabelOption.js';

export const schema = {
  input: z.strictObject({
    messageId: z.string().describe('The ID of the message to add the label to.'),
    labelOption: LabelOption,
  }),
  output: z.object({}),
};
