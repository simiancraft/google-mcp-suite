import { z } from 'zod';
import { SuggestionThread } from '../../entities/SuggestionThread.js';

export const schema = {
  input: z.strictObject({
    documentId: z.string().min(1).describe('The ID of the document to read.'),
  }),
  output: z.object({
    documentId: z.string().describe('The ID of the document.'),
    suggestions: z
      .array(SuggestionThread)
      .describe('Suggestion threads, empty if none were returned.'),
  }),
};
