import { z } from 'zod';

/**
 * Shared fields for a single curated documents.batchUpdate request.
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/batchUpdate#WriteControl
 */
export const BatchUpdateInput = z.strictObject({
  documentId: z.string().describe('The ID of the document to update.'),
  writeControl: z
    .union([
      z.strictObject({
        requiredRevisionId: z
          .string()
          .min(1)
          .describe('Reject the edit unless this is the latest revision.'),
      }),
      z.strictObject({
        targetRevisionId: z
          .string()
          .min(1)
          .describe('Let Docs merge intervening changes since this recent revision.'),
      }),
    ])
    .optional()
    .describe(
      'Supply exactly one revision ID from get_document or a previous edit. Omit to edit the latest revision.',
    ),
});

export type BatchUpdateInput = z.infer<typeof BatchUpdateInput>;
