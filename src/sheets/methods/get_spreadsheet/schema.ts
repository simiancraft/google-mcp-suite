import { z } from 'zod';
import { SpreadsheetReadout } from '../../entities/Spreadsheet.js';

export const schema = {
  input: z.strictObject({
    spreadsheetId: z.string().describe('The spreadsheet to retrieve.'),
    ranges: z
      .array(z.string())
      .optional()
      .describe(
        'The ranges to retrieve from the spreadsheet, in A1 notation. Limiting the ranges returns only the portions of the spreadsheet that intersect them, so sheets outside every range are not returned.',
      ),
    includeGridData: z
      .boolean()
      .optional()
      .describe(
        "True if grid data should be returned: each sheet's cells as one block per requested range, or one block for the whole sheet when no range is requested. Defaults to false.",
      ),
    commentsViewMode: z
      .enum(['COMMENTS_VIEW_MODE_OMITTED', 'COMMENTS_VIEW_MODE_INCLUDED'])
      .optional()
      .describe(
        'Include comment threads and cell anchors. Defaults to COMMENTS_VIEW_MODE_OMITTED.',
      ),
  }),
  output: SpreadsheetReadout,
};
