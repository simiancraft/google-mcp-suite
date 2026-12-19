import { z } from 'zod';
import { CreatedPost, commentId, content, spreadsheetId } from '../../entities/CommentWrite.js';
import { GridCoordinate } from '../../entities/GridCoordinate.js';

export const schema = {
  input: z.strictObject({
    spreadsheetId,
    coordinate: GridCoordinate.describe('The cell to anchor the comment to.'),
    content,
  }),
  output: z.object({
    commentId,
    anchorId: z.string().optional().describe('The ID of the cell anchor.'),
    headPost: CreatedPost.optional().describe('The first post in the thread.'),
  }),
};
