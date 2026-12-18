import { z } from 'zod';
import { Document } from '../../entities/Document.js';

export const schema = {
  input: z.strictObject({
    documentId: z.string().describe('The ID of the document to retrieve.'),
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
