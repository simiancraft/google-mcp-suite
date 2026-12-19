import { z } from 'zod';

export const schema = {
  input: z.strictObject({
    fileId: z.string().describe('The ID of the file containing the thread.'),
    commentId: z.string().describe('The ID of the initial comment in the thread.'),
    replyContent: z.string().min(1).describe('Non-empty plain text to post as a reply.'),
  }),
  output: z.object({
    postId: z.string().describe('The ID of the new post.'),
    content: z.string().optional().describe('The text of the post.'),
    authorName: z.string().optional().describe('The display name of the post author.'),
    modifiedTime: z.string().optional().describe('When the post was last modified (RFC 3339).'),
  }),
};
