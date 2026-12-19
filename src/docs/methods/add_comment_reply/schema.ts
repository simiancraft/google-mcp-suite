import { z } from 'zod';
import { CommentReceipt } from '../../entities/CommentReceipt.js';
import { Post } from '../../entities/Post.js';
import { PostText, ThreadTarget } from '../../entities/ThreadTarget.js';

const reply = z
  .strictObject({
    content: PostText.optional().describe(
      'Plain text up to 2048 UTF-8 bytes. Required unless resolving or reopening a comment.',
    ),
    commentAction: z
      .enum(['COMMENT_ACTION_TYPE_UNSPECIFIED', 'NO_COMMENT_ACTION_CHANGE', 'RESOLVE', 'REOPEN'])
      .optional()
      .describe('Action on a comment thread only.'),
    assigneeEmail: PostText.optional().describe(
      'New assignee for an already assigned comment, up to 2048 UTF-8 bytes. Cannot accompany RESOLVE or REOPEN.',
    ),
  })
  .refine(
    ({ content, commentAction, assigneeEmail }) =>
      commentAction === 'RESOLVE' || commentAction === 'REOPEN'
        ? assigneeEmail === undefined
        : !!content,
    'Supply content, or resolve or reopen without an assignment.',
  );

export const schema = {
  input: ThreadTarget.safeExtend({ post: reply }).refine(
    ({ suggestionId, post }) =>
      suggestionId === undefined ||
      (post.commentAction === undefined && post.assigneeEmail === undefined),
    'Suggestion replies accept only content.',
  ),
  output: CommentReceipt.extend({
    post: Post.optional().describe('The new reply when returned by Docs.'),
  }),
};
