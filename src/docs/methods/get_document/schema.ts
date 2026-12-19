import { z } from 'zod';
import { Document } from '../../entities/Document.js';

export const schema = {
  input: z.strictObject({
    documentId: z.string().describe('The ID of the document to retrieve.'),
    includeTabsContent: z
      .boolean()
      .optional()
      .describe(
        'Set true to read all tabs and child tabs with their own content. False or omitted returns the first tab at the document root.',
      ),
    suggestionsViewMode: z
      .enum([
        'DEFAULT_FOR_CURRENT_ACCESS',
        'SUGGESTIONS_INLINE',
        'PREVIEW_SUGGESTIONS_ACCEPTED',
        'PREVIEW_WITHOUT_SUGGESTIONS',
      ])
      .optional()
      .describe(
        'Show suggestions inline or preview all suggestions accepted or rejected. Omit to use the default for your access level.',
      ),
  }),
  output: Document,
};
