import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { DropdownDefinitionChanges } from '../../entities/DropdownDefinition.js';

export const schema = {
  input: z.strictObject({
    ...BatchUpdateInput.shape,
    tabId: z.string().min(1).optional().describe('The target tab ID. Defaults to the first tab.'),
    dropdownDefinitionId: z.string().min(1).describe('The definition ID in the target tab.'),
    dropdownDefinitionProperties: DropdownDefinitionChanges.refine(
      (p) => p.title !== undefined || p.options !== undefined,
      'Supply title or options.',
    ).describe('Only the supplied properties change.'),
    selectedOptionIdReplacements: z
      .record(z.string(), z.string())
      .optional()
      .describe(
        'Map each removed option still selected in a chip to an option ID in the new list.',
      ),
  }),
  output: BatchUpdateReceipt,
};
