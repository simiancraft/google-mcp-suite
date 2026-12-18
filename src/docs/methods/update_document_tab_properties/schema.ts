import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { TabProperties } from '../../entities/TabProperties.js';

export const schema = {
  input: z.strictObject({
    documentId: z.string().min(1).describe('The ID of the document to update.'),
    writeControl: BatchUpdateInput.shape.writeControl,
    tabId: z.string().min(1).describe('The ID of the tab to update.'),
    tabProperties: TabProperties.refine(
      (properties) => Object.values(properties).some((value) => value !== undefined),
      {
        message: 'Provide at least one tab property to update.',
      },
    ).describe('The properties to change. Omitted fields stay unchanged.'),
  }),
  output: BatchUpdateReceipt,
};
