import { z } from 'zod';

/** A head post or reply on a suggested change. */
const Post = z.object({
  postId: z.string().nullish().describe('The unique ID of the post.'),
  content: z.string().nullish().describe('The text of the post.'),
  contentHtml: z.string().nullish().describe('The post as HTML.'),
  suggestionAction: z.string().nullish().describe('The action taken on the suggestion.'),
  deleted: z.boolean().nullish().describe('Deleted posts omit content and author information.'),
  createTime: z.string().nullish().describe('When the post was created.'),
  updateTime: z.string().nullish().describe('When the post was last updated.'),
  author: z
    .object({
      user: z.string().nullish().describe('The author’s user resource name.'),
      displayName: z.string().nullish().describe('The display name of the author.'),
      anonymous: z.boolean().nullish().describe('Whether the author is anonymous.'),
      me: z.boolean().nullish().describe('Whether the author is the current user.'),
    })
    .optional()
    .describe('The user who created the post.'),
});

/**
 * A suggested change and its discussion.
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents#SuggestionThread
 */
export const SuggestionThread = z.object({
  suggestionId: z.string().nullish().describe('The unique ID of the suggestion.'),
  status: z.string().nullish().describe('Whether the suggestion is open, accepted, or rejected.'),
  summaryText: z.string().nullish().describe('Plain text summary of the suggested changes.'),
  summaryHtml: z.string().nullish().describe('HTML summary of the suggested changes.'),
  headPost: Post.optional().describe('The first post in the thread.'),
  replies: z.array(Post).optional().describe('Replies in the order returned by Docs.'),
});

export type SuggestionThread = z.infer<typeof SuggestionThread>;
