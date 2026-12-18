import { z } from 'zod';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';

export const schema = {
  input: z.strictObject({
    documentId: z.string().min(1).describe('The ID of the document to update.'),
    tabId: z.string().min(1).describe('The ID of the tab to delete.'),
  }),
  output: BatchUpdateReceipt,
};
