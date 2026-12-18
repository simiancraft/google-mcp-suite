import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { Range } from '../../entities/Range.js';

export const schema = {
  input: z.strictObject({
    ...BatchUpdateInput.shape,
    range: Range.describe('The range to delete bullets from.'),
  }),
  output: BatchUpdateReceipt,
};
