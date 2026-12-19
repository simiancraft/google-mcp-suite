import { z } from 'zod';

/** Targets and plain text shared by the Sheets comment requests. */
export const spreadsheetId = z
  .string()
  .min(1)
  .describe('The ID of the spreadsheet containing the cell.');
export const commentId = z.string().min(1).describe('The ID of the comment thread.');
export const postId = z.string().min(1).describe('The ID of the post within the thread.');
export const content = z
  .string()
  .min(1)
  .refine((value) => Buffer.byteLength(value) <= 2048, 'Comment text exceeds 2048 UTF-8 bytes.')
  .describe('Plain text of the post, up to 2048 UTF-8 bytes.');

/** The post returned when starting a thread or adding a reply. */
export const CreatedPost = z.object({
  postId,
  content: z.string().optional().describe('The text of the new post.'),
});
