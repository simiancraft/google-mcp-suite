import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { Dropdown } from '../../entities/Dropdown.js';
import { Location } from '../../entities/Location.js';

export const schema = {
  input: z
    .strictObject({
      ...BatchUpdateInput.shape,
      tabId: Location.shape.tabId,
      dropdownDefinitionId: z.string().min(1).describe('The ID of a definition in this tab.'),
      selectedOptionId: z
        .string()
        .min(1)
        .optional()
        .describe('Initial selection. Defaults to the first option.'),
      index: Location.shape.index
        .optional()
        .describe('UTF-16 index inside a paragraph. Omit to append to the segment.'),
      segmentId: Location.shape.segmentId,
    })
    .refine(
      ({ index, segmentId }) => index !== 0 || Boolean(segmentId),
      'Body insertions start at index 1.',
    ),
  output: BatchUpdateReceipt.extend({
    dropdown: Dropdown.optional().describe('The inserted dropdown returned by Docs.'),
  }),
};
