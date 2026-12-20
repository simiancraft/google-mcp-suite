import { sheetsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * The projection carries identity, spreadsheet properties, per-sheet
 * properties, and each sheet's reactive collections: the basic filter,
 * filter views (with stable IDs), protected ranges (IDs always, editor lists
 * where the caller can see them), conditional format rules (in order; the
 * array position is the rule index), banded ranges (with IDs or references),
 * ordered row and column groups (updates select by range plus depth; deletes
 * take a range), slicers (with stable IDs), drawings (with IDs), embedded
 * images (with IDs), and merged ranges. Use this read to discover object IDs
 * for embedded-object position, border, and delete operations. Two views are
 * opt-in and independent: comments with their sheet anchors
 * (`commentsViewMode`) and grid data (`includeGridData`), each sheet's cells
 * as bounded blocks, one per requested range. The request always carries a
 * `fields` mask built from the projection's allowlist, and that mask, not
 * the REST `includeGridData` flag it overrides, selects the cells. Plain
 * cell values are still cheapest through the values operations.
 */
export const rest_get_spreadsheet = sheetsOperation({
  description:
    "Get a spreadsheet by id: its properties (title, locale, time zone), the properties of every sheet (tab), and each sheet's basic filter, filter views (with IDs), protected ranges (with IDs; editor lists where the caller has edit access), conditional format rules in index order, banded ranges (with IDs or references), ordered row and column groups, slicers (with IDs), drawings (with IDs), embedded images (with IDs), and merged ranges; the discovery read for filter, rule, protection, banding, grouping, slicer, merge, and embedded-object operations (update_embedded_object_position, update_embedded_object_border, and delete_embedded_object). Set commentsViewMode to COMMENTS_VIEW_MODE_INCLUDED for comment threads and cell anchors. Set includeGridData to true for each sheet's cells (entered and effective values, formatted value, note, hyperlink, data validation rule, formats, and rich text runs) as one block per requested range, and pass ranges in A1 notation to bound the read; without ranges, grid data covers every cell of every sheet. Plain cell values are read with the values operations.",
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/get',
  schema,
  handler,
});
