import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { SubstringMatchCriteria } from '../../entities/SubstringMatchCriteria.js';

export const schema = {
  input: z.strictObject({
    ...BatchUpdateInput.shape,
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
