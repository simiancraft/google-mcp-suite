import { z } from 'zod';
import { BatchUpdateInput } from './BatchUpdateInput.js';

/** The thread containing a Docs post. */
export const ThreadTarget = BatchUpdateInput.extend({
  commentId: z
    .string()
    .min(1)
    .optional()
    .describe('Comment thread ID. Omit when using suggestionId.'),
  suggestionId: z
    .string()
    .min(1)
    .optional()
    .describe('Suggestion thread ID. Omit when using commentId.'),
}).refine(
  ({ commentId, suggestionId }) => (commentId !== undefined) !== (suggestionId !== undefined),
  'Supply exactly one of commentId or suggestionId.',
);

export const PostTarget = ThreadTarget.safeExtend({
  postId: z.string().min(1).describe('ID of the post in the selected thread.'),
});

export const PostText = z
  .string()
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 2048, 'Must not exceed 2048 UTF-8 bytes.');
