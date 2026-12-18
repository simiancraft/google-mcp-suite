import { z } from 'zod';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { ChipInsertion } from '../../entities/ChipInsertion.js';

export const schema = {
  input: ChipInsertion.safeExtend({
    uri: z.url().describe('The URI of the resource to link.'),
  }),
  output: BatchUpdateReceipt,
};
