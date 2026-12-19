import { sheetsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * The filtered twin of `get_spreadsheet`: the same projection, scoped to the
 * portions of the spreadsheet the data filters match, with the grid readout
 * as its opt-in. The request body's `commentsViewMode` and
 * `excludeTablesInBandedRanges` are not carried.
 */
export const get_spreadsheet_by_data_filter = sheetsOperation({
  description:
    'Get a spreadsheet scoped by data filters (A1 ranges, grid ranges, or developer-metadata lookups): the portions of the spreadsheet that intersect ranges matched by any filter, in the get_spreadsheet projection (spreadsheet properties, sheet properties, and sheet-level collections). Set includeGridData to true to also read the matched cells as blocks located by their first row and column: entered and effective values, the formatted value, note, hyperlink, data validation rule (dropdown chips included), entered and effective formats, and rich text runs. Comment threads are read with get_spreadsheet.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/getByDataFilter',
  schema,
  handler,
});
