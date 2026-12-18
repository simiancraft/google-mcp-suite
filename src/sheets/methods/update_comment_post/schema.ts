import { z } from 'zod';
import { commentId, content, postId, spreadsheetId } from '../../entities/CommentWrite.js';

export const schema = {
  input: z.strictObject({ spreadsheetId, commentId, postId, content }),
  output: z.object({ spreadsheetId, commentId, postId }),
};
