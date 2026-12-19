import { z } from 'zod';
import { DataFilter } from '../../entities/DataFilter.js';
import { SpreadsheetReadout } from '../../entities/Spreadsheet.js';

export const schema = {
  input: z.strictObject({
    spreadsheetId: z.string().describe('The spreadsheet to request.'),
    dataFilters: z
      .array(DataFilter)
      .min(1)
      .describe(
        'The DataFilters used to select which ranges to retrieve from the spreadsheet; the portions of the spreadsheet intersecting ranges matched by any filter are returned.',
      ),
    includeGridData: z
      .boolean()
      .optional()
      .describe(
        "True if grid data should be returned: each returned sheet's data holds the matched cells as bounded CellData blocks. Defaults to false.",
      ),
  }),
  output: SpreadsheetReadout,
};
