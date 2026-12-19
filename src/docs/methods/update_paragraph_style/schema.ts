import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { ParagraphStyle } from '../../entities/ParagraphStyle.js';
import { Range } from '../../entities/Range.js';
import { styleEditError, validStyleEdit } from '../../lib/styleMask.js';

export const schema = {
  input: z
    .strictObject({
      ...BatchUpdateInput.shape,
      range: Range.describe('The range overlapping the paragraphs to style.'),
      resetFields: z
        .array(ParagraphStyle.keyof())
        .min(1)
        .optional()
        .describe(
          'Fields to reset to inherited or default values. Omit their values from paragraphStyle.',
        ),
      paragraphStyle: ParagraphStyle.optional().describe(
        'The styles to set on every paragraph the range overlaps.',
      ),
    })
    .refine(({ paragraphStyle, resetFields }) => validStyleEdit(paragraphStyle, resetFields), {
      message: styleEditError,
    }),
  output: BatchUpdateReceipt,
};
