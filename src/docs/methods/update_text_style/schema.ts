import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { Range } from '../../entities/Range.js';
import { TextStyle } from '../../entities/TextStyle.js';
import { styleEditError, validStyleEdit } from '../../lib/styleMask.js';

export const schema = {
  input: z
    .strictObject({
      ...BatchUpdateInput.shape,
      range: Range.describe(
        'The range of text to style; the API may extend it to include adjacent newlines.',
      ),
      resetFields: z
        .array(TextStyle.keyof())
        .min(1)
        .optional()
        .describe(
          'Fields to reset to inherited or default values. Omit their values from textStyle. Include link to remove a hyperlink.',
        ),
      textStyle: TextStyle.optional().describe('The styles to set.'),
    })
    .refine(({ textStyle, resetFields }) => validStyleEdit(textStyle, resetFields), {
      message: styleEditError,
    }),
  output: BatchUpdateReceipt,
};
