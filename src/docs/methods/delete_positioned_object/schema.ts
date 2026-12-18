import { z } from 'zod';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';

export const schema = {
  input: z.strictObject({
    documentId: z.string().describe('The ID of the document to update.'),
    tabId: z.string().min(1).optional().describe('The tab to update. Defaults to the first tab.'),
    objectId: z.string().min(1).describe('The ID of the positioned object to delete.'),
  }),
  output: BatchUpdateReceipt,
};
