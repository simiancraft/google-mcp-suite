import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';

export const schema = {
  input: z.strictObject({
    ...BatchUpdateInput.shape,
    tabId: z.string().min(1).optional().describe('The target tab ID. Defaults to the first tab.'),
    dropdownDefinitionId: z.string().min(1).describe('The definition ID in the target tab.'),
  }),
  output: BatchUpdateReceipt,
};
