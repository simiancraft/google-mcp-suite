import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { TabsCriteria } from '../../entities/TabsCriteria.js';

export const schema = {
  input: z
    .strictObject({
      ...BatchUpdateInput.shape,
      tabsCriteria: TabsCriteria.optional().describe(
        'Limit the request to these tabs. Defaults to all tabs.',
      ),
      namedRangeId: z
        .string()
        .optional()
        .describe(
          'The ID of the named range whose content will be replaced. If there is no named range with the given ID, a 400 bad request error is returned. Exactly one of namedRangeId and namedRangeName must be provided.',
        ),
      namedRangeName: z
        .string()
        .optional()
        .describe(
          'The name of the NamedRanges whose content will be replaced: the content of every named range with the given name is replaced, and if none exist the request is a no-op. Exactly one of namedRangeId and namedRangeName must be provided.',
        ),
      text: z
        .string()
        .describe('The text that replaces the content of the specified named range(s).'),
    })
    .refine(
      (input) => (input.namedRangeId === undefined) !== (input.namedRangeName === undefined),
      {
        message: 'Exactly one of namedRangeId and namedRangeName must be provided.',
      },
    ),
  output: BatchUpdateReceipt,
};
