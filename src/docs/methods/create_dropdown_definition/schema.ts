import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { DropdownDefinitionProperties } from '../../entities/DropdownDefinition.js';

export const schema = {
  input: z.strictObject({
    ...BatchUpdateInput.shape,
    tabId: z.string().min(1).optional().describe('The target tab ID. Defaults to the first tab.'),
    dropdownDefinition: z
      .strictObject({
        dropdownDefinitionId: z
          .string()
          .regex(/^kix\.[a-zA-Z0-9_-]{2,14}$/)
          .optional()
          .describe('Unique definition ID. Omit to generate one.'),
        dropdownDefinitionProperties: DropdownDefinitionProperties.describe(
          'The initial title and options.',
        ),
      })
      .describe('The dropdown definition to create.'),
  }),
  output: BatchUpdateReceipt.extend({
    dropdownDefinitionId: z
      .string()
      .describe('The created definition ID for updates and deletion.'),
  }),
};
