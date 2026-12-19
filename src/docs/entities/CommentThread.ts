import { z } from 'zod';
import { Post } from './Post.js';

/**
 * A comment anchored to document content.
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents#CommentThread
 */
export const CommentThread = z.object({
  commentId: z.string().optional().describe('Unique thread ID.'),
  anchorId: z.string().optional().describe('ID of the anchor, which multiple threads can share.'),
  status: z.string().optional().describe('Whether the thread is open or resolved.'),
  plainTextQuote: z.string().optional().describe('Text quoted when the comment was created.'),
  headPost: Post.optional().describe('First post in the thread.'),
  replies: z.array(Post).describe('Replies in the order returned by Docs.'),
});

export type CommentThread = z.infer<typeof CommentThread>;
