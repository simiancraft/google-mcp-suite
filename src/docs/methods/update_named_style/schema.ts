import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { ParagraphStyle } from '../../entities/ParagraphStyle.js';
import { TextStyle } from '../../entities/TextStyle.js';

// An empty group in the mask would reset all its properties.
function hasChanges(style: object) {
  return Object.values(style).some((value) => value !== undefined);
}

export const schema = {
  input: z
    .strictObject({
      ...BatchUpdateInput.shape,
      tabId: z.string().optional().describe('The tab to update. Defaults to the first tab.'),
      namedStyleType: ParagraphStyle.shape.namedStyleType
        .unwrap()
        .describe('The named style to update.'),
      textStyle: TextStyle.refine(hasChanges)
        .optional()
        .describe('Character properties to set on the named style.'),
      paragraphStyle: ParagraphStyle.omit({ namedStyleType: true })
        .refine(hasChanges)
        .optional()
        .describe('Paragraph properties to set on the named style.'),
    })
    .refine(
      ({ textStyle, paragraphStyle }) => textStyle !== undefined || paragraphStyle !== undefined,
      {
        message: 'Provide textStyle, paragraphStyle, or both with at least one field each.',
      },
    ),
  output: BatchUpdateReceipt,
};
