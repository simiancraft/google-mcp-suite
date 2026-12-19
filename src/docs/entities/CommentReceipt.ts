import { z } from 'zod';
import { BatchUpdateReceipt } from './BatchUpdateReceipt.js';

/** Batch-level outcome of a comment write, independent of any individual reply. */
export const CommentReceipt = BatchUpdateReceipt.extend({
  commentUpdateState: z
    .string()
    .optional()
    .describe(
      'Whether the batch saved the requested comment updates. A failure can have no reply.',
    ),
});

export type CommentReceipt = z.infer<typeof CommentReceipt>;
