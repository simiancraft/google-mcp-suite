import { z } from 'zod';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { ChipInsertion } from '../../entities/ChipInsertion.js';

export const schema = {
  input: ChipInsertion.safeExtend({
    email: z.email().describe('The email address of the person to mention.'),
  }),
  output: BatchUpdateReceipt,
};
