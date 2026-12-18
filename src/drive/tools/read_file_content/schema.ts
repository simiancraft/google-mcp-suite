import { z } from 'zod';

const Post = z.object({
  postId: z.string().describe('The ID of the post.'),
  content: z.string().optional().describe('The text of the post.'),
  authorName: z.string().optional().describe('The display name of the post author.'),
  modifiedTime: z.string().optional().describe('When the post was last modified (RFC 3339).'),
});

const CommentThread = z.object({
  commentId: z.string().describe('The ID of the initial comment.'),
  status: z.enum(['STATUS_UNSPECIFIED', 'OPEN', 'RESOLVED']).describe('The thread status.'),
  headPost: Post.describe('The initial comment.'),
  replies: z.array(Post).describe('Replies in chronological order.'),
});

export const schema = {
  input: z.strictObject({
    fileId: z.string().describe('The ID of the file to retrieve.'),
    includeComments: z
      .boolean()
      .optional()
      .describe(
        'Include threads for Docs, Sheets, and Slides. Use for feedback, action items, or discussion, and before replying or resolving.',
      ),
  }),
  output: z.object({
    fileContent: z
      .string()
      .describe('Text representation with optional comment references. Empty when unsupported.'),
    commentThreads: z
      .array(CommentThread)
      .optional()
      .describe('Threads keyed by the comment IDs referenced in the text.'),
    textFormattingNotSupported: z
      .boolean()
      .describe('True when this file has no supported text representation.'),
    commentsNotSupported: z
      .boolean()
      .optional()
      .describe('Present only when comments were requested but are unsupported.'),
    viewUrl: z.string().optional().describe('URL to open the file.'),
    title: z.string().optional().describe('The file name.'),
    sharedDriveId: z.string().optional().describe('The containing shared drive ID, if any.'),
  }),
};
