import { z } from 'zod';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { TabProperties } from '../../entities/TabProperties.js';

export const schema = {
  input: z.strictObject({
    documentId: z.string().min(1).describe('The ID of the document to update.'),
    tabProperties: TabProperties.optional().describe('Initial properties of the new tab.'),
  }),
  output: BatchUpdateReceipt.extend({
    tabId: z
      .string()
      .describe('The ID of the new tab, or an empty string if absent from the reply.'),
  }),
};
