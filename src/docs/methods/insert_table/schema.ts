import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { Location } from '../../entities/Location.js';

export const schema = {
  input: z
    .strictObject({
      ...BatchUpdateInput.shape,
      tabId: Location.shape.tabId,
      rows: z.number().int().min(1).describe('The number of rows in the table.'),
      columns: z.number().int().min(1).describe('The number of columns in the table.'),
      index: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe(
          'The UTF-16 index inside an existing paragraph. Body content starts at index 1, and header and footer content starts at index 0. Omit to append to the selected segment. A leading newline puts the table at index + 1. Re-read the document after edits because indices shift.',
        ),
      segmentId: z
        .string()
        .optional()
        .describe(
          'The headerId or footerId from get_document. An empty or omitted ID selects the body. Tables cannot be inserted in footnotes.',
        ),
    })
    .refine((input) => input.index !== 0 || Boolean(input.segmentId), {
      message: 'Body insertions start at index 1. Index 0 requires a header or footer segmentId.',
    }),
  output: BatchUpdateReceipt,
};
