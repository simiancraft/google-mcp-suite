import { z } from 'zod';
import { commentId, spreadsheetId } from '../../entities/CommentWrite.js';

export const schema = {
  input: z.strictObject({ spreadsheetId, commentId }),
  output: z.object({ spreadsheetId, commentId }),
};
