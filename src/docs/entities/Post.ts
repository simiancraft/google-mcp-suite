import { z } from 'zod';
import { PostAuthor } from './PostAuthor.js';

/**
 * A head post or reply in a comment or suggestion thread.
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents#Post
 */
export const Post = z.object({
  postId: z.string().optional().describe('Unique post ID.'),
  content: z.string().optional().describe('Plain text of the post.'),
  contentHtml: z.string().optional().describe('HTML of the post.'),
  author: PostAuthor.optional().describe('Author of the post, absent for deleted posts.'),
  deleted: z.boolean().optional().describe('Whether the post was deleted.'),
  assigneeEmail: z.string().optional().describe('Email address of the new assignee.'),
  commentAction: z.string().optional().describe('Action taken on the comment.'),
  suggestionAction: z.string().optional().describe('Action taken on the suggestion.'),
  createTime: z.string().optional().describe('Time the post was created.'),
  updateTime: z.string().optional().describe('Time the post was last updated.'),
  fromCopiedDocument: z.boolean().optional().describe('Whether the post came from a copy.'),
  fromDocumentComparison: z
    .boolean()
    .optional()
    .describe('Whether the post came from a comparison.'),
  fromImportedDocument: z.boolean().optional().describe('Whether the post came from an import.'),
});

export type Post = z.infer<typeof Post>;
