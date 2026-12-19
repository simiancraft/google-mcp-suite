import { z } from 'zod';
import { BatchUpdateInput } from './BatchUpdateInput.js';

/** A suggestion to accept, reject, or delete. */
export const SuggestionTarget = BatchUpdateInput.extend({
  documentId: z.string().min(1).describe('The ID of the document to update.'),
  suggestionId: z.string().min(1).describe('The ID of the suggestion.'),
});
