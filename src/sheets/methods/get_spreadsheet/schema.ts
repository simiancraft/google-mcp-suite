import { z } from 'zod';
import { SpreadsheetReadout } from '../../entities/Spreadsheet.js';

export const schema = {
  input: z.strictObject({
    spreadsheetId: z.string().describe('The spreadsheet to retrieve.'),
    commentsViewMode: z
      .enum(['COMMENTS_VIEW_MODE_OMITTED', 'COMMENTS_VIEW_MODE_INCLUDED'])
      .optional()
      .describe(
        'Include comment threads and cell anchors. Defaults to COMMENTS_VIEW_MODE_OMITTED.',
      ),
  }),
  output: SpreadsheetReadout,
};
