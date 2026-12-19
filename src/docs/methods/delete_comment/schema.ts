import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { CommentReceipt } from '../../entities/CommentReceipt.js';

export const schema = {
  input: BatchUpdateInput.extend({
    documentId: z.string().min(1).describe('The ID of the document to update.'),
    commentId: z.string().min(1).describe('The ID of the comment thread to delete.'),
  }),
  output: CommentReceipt,
};
