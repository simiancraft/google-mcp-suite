import { z } from 'zod';
import { LabelOption } from '../../entities/LabelOption.js';

export const schema = {
  input: z.strictObject({
    threadId: z.string().describe('The ID of the thread to add the label to.'),
    labelOption: LabelOption,
  }),
  output: z.object({}),
};
