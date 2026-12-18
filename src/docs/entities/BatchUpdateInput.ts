import { z } from 'zod';

const writeMode = z
  .enum(['WRITE_MODE_UNSPECIFIED', 'EDIT', 'SUGGEST'])
  .describe(
    'Use SUGGEST to propose changes. EDIT, WRITE_MODE_UNSPECIFIED, and omission apply normal edits.',
  );

/**
 * Shared fields for a single curated documents.batchUpdate request.
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/batchUpdate#WriteControl
 */
export const BatchUpdateInput = z.strictObject({
  documentId: z.string().describe('The ID of the document to update.'),
  writeControl: z
    .union([
      z.strictObject({ writeMode }),
      z.strictObject({
        writeMode: writeMode.optional(),
        requiredRevisionId: z
          .string()
          .min(1)
          .describe('Reject the edit unless this is the latest revision.'),
      }),
      z.strictObject({
        writeMode: writeMode.optional(),
        targetRevisionId: z
          .string()
          .min(1)
          .describe('Let Docs merge intervening changes since this recent revision.'),
      }),
    ])
    .optional()
    .describe(
      'Supply a write mode, one revision ID from get_document or a previous edit, or both. Without a revision ID, edits use the latest revision.',
    ),
});

export type BatchUpdateInput = z.infer<typeof BatchUpdateInput>;
