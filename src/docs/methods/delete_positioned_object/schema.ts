import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';

export const schema = {
  input: z.strictObject({
    ...BatchUpdateInput.shape,
    objectId: z.string().min(1).describe('The ID of the positioned object to delete.'),
  }),
  output: BatchUpdateReceipt,
};
