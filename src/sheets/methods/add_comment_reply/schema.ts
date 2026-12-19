import { z } from 'zod';
import { CreatedPost, commentId, content, spreadsheetId } from '../../entities/CommentWrite.js';

export const schema = {
  input: z.strictObject({ spreadsheetId, commentId, content }),
  output: CreatedPost,
};
