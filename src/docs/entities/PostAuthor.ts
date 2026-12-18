import { z } from 'zod';

/**
 * The user who created a post.
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents#PostAuthor
 */
export const PostAuthor = z.object({
  user: z.string().optional().describe('User resource name, when available.'),
  displayName: z.string().optional().describe('Display name of the author.'),
  anonymous: z.boolean().optional().describe('Whether the author is anonymous.'),
  me: z.boolean().optional().describe('Whether the author is the current user.'),
});

export type PostAuthor = z.infer<typeof PostAuthor>;
