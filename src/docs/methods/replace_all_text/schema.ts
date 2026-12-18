import { z } from 'zod';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { SubstringMatchCriteria } from '../../entities/SubstringMatchCriteria.js';
import { TabsCriteria } from '../../entities/TabsCriteria.js';

export const schema = {
  input: z.strictObject({
    documentId: z.string().describe('The ID of the document to update.'),
    tabsCriteria: TabsCriteria.optional().describe(
      'Limit the request to these tabs. Defaults to all tabs.',
    ),
    containsText: SubstringMatchCriteria.describe(
      'Finds text matching a literal substring or regular expression.',
    ),
    replaceText: z
      .string()
      .describe('The text that will replace the matched text; empty deletes the matches.'),
  }),
  output: BatchUpdateReceipt.extend({
    occurrencesChanged: z
      .number()
      .int()
      .describe('The number of occurrences changed by replacing all text.'),
  }),
};
