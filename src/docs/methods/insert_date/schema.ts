import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { DateElementProperties } from '../../entities/DateElementProperties.js';
import { Location } from '../../entities/Location.js';

export const schema = {
  input: z
    .strictObject({
      ...BatchUpdateInput.shape,
      tabId: Location.shape.tabId,
      dateElementProperties: DateElementProperties.describe(
        'The instant and display settings for the date element.',
      ),
      index: Location.shape.index
        .optional()
        .describe(
          'UTF-16 index inside an existing paragraph. Body content starts at 1. Omit to append to the segment.',
        ),
      segmentId: z
        .string()
        .optional()
        .describe('Header or footer ID. Omit or leave empty for the document body.'),
    })
    .refine(
      ({ index, segmentId }) => index !== 0 || Boolean(segmentId),
      'Body insertions start at index 1.',
    ),
  output: BatchUpdateReceipt,
};
