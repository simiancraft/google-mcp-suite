import { z } from 'zod';
import { commentId, postId, spreadsheetId } from '../../entities/CommentWrite.js';

export const schema = {
  input: z.strictObject({ spreadsheetId, commentId, postId }),
  output: z.object({ spreadsheetId, commentId, postId }),
};
