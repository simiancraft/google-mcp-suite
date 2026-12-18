import { z } from 'zod';
import { Label } from '../../entities/Label.js';

export const schema = {
  input: z.strictObject({}),
  output: z.object({
    labels: z.array(Label).describe('All labels on the account.'),
  }),
};
