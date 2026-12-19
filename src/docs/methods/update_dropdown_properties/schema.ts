import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { Location } from '../../entities/Location.js';

export const schema = {
  input: z.strictObject({
    ...BatchUpdateInput.shape,
    tabId: Location.shape.tabId,
    dropdownId: z.string().min(1).describe('The ID of the chip to update.'),
    dropdownProperties: z
      .strictObject({
        selectedOptionId: z.string().min(1).describe('An option ID from the chip’s definition.'),
      })
      .describe('The new selection.'),
  }),
  output: BatchUpdateReceipt,
};
