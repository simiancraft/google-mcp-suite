import { z } from 'zod';

/**
 * What every curated write reports: the document the update was applied to
 * and any reported post-write revision and suggestion outcome. A projection of the
 * REST BatchUpdateDocumentResponse, produced by `lib/batch.ts`.
 *
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/batchUpdate#response-body
 */
export const BatchUpdateReceipt = z.object({
  documentId: z.string().describe('The document the update was applied to.'),
  revisionId: z
    .string()
    .optional()
    .describe('The revision of the document after the write, when Google reports one.'),
  suggestionResponse: z
    .object({
      createdSuggestionIds: z
        .array(z.string())
        .optional()
        .describe('IDs of suggestions created during the update.'),
      updatedSummarySuggestionIds: z
        .array(z.string())
        .optional()
        .describe('IDs of suggestions whose summaries were updated during the update.'),
      deletedSuggestionIds: z
        .array(z.string())
        .optional()
        .describe('IDs of suggestions deleted during the update.'),
      acceptedSuggestionIds: z
        .array(z.string())
        .optional()
        .describe('IDs of suggestions accepted during the update.'),
      rejectedSuggestionIds: z
        .array(z.string())
        .optional()
        .describe('IDs of suggestions rejected during the update.'),
    })
    .optional()
    .describe('The suggestion outcome Google reported for this request.'),
});

export type BatchUpdateReceipt = z.infer<typeof BatchUpdateReceipt>;
