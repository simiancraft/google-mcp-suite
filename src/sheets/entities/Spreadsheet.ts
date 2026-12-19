import { z } from 'zod';
import { BandedRange } from './BandedRange.js';
import { BasicFilterReadout } from './BasicFilter.js';
import { CommentAnchor, CommentThread } from './CommentThread.js';
import { ConditionalFormatRuleReadout } from './ConditionalFormatRuleReadout.js';
import { DimensionGroup } from './DimensionGroup.js';
import { Drawing } from './Drawing.js';
import { EmbeddedImage } from './EmbeddedImage.js';
import { FilterViewReadout } from './FilterView.js';
import { GridData } from './GridData.js';
import { GridRange } from './GridRange.js';
import { NamedRange } from './NamedRange.js';
import { ProtectedRange } from './ProtectedRange.js';
import { SheetProperties } from './SheetProperties.js';
import { Slicer } from './Slicer.js';
import { SpreadsheetProperties } from './SpreadsheetProperties.js';

/**
 * One sheet (tab) in the Spreadsheet projection: its properties, flattened,
 * plus the sheet-level collections (filters, protected ranges, conditional
 * format rules, banded ranges, dimension groups, slicers, drawings,
 * embedded images, and merged ranges). Grid
 * data is still never carried.
 */
const Sheet = SheetProperties.extend({
  basicFilter: BasicFilterReadout.optional().describe(
    'The basic filter on this sheet, if one exists; its range, sort specifications, and per-column filter specifications.',
  ),
  filterViews: z
    .array(FilterViewReadout)
    .optional()
    .describe(
      'The filter views on this sheet; absent when there are none. Each carries the filterViewId used as update_filter_view.filterViewId and as duplicate_filter_view/delete_filter_view.filterId.',
    ),
  protectedRanges: z
    .array(ProtectedRange)
    .optional()
    .describe(
      'The protected ranges on this sheet; absent when there are none. Each carries the protectedRangeId that update_protected_range and delete_protected_range take.',
    ),
  conditionalFormats: z
    .array(ConditionalFormatRuleReadout)
    .optional()
    .describe(
      'The conditional format rules on this sheet, in rule order; absent when there are none. The array index is the index that update_conditional_format_rule, move_conditional_format_rule, and delete_conditional_format_rule take.',
    ),
  bandedRanges: z
    .array(BandedRange)
    .optional()
    .describe(
      'The banded ranges on this sheet; absent when there are none. A readout can carry bandedRangeId, used by update_banding and delete_banding, or bandedRangeReference when an ID is not supported.',
    ),
  rowGroups: z
    .array(DimensionGroup)
    .optional()
    .describe(
      'All row groups on this sheet, ordered by increasing range start index and then group depth. Groups have no ID; update_dimension_group selects by range and depth, while delete_dimension_group takes a range.',
    ),
  columnGroups: z
    .array(DimensionGroup)
    .optional()
    .describe(
      'All column groups on this sheet, ordered by increasing range start index and then group depth. Groups have no ID; update_dimension_group selects by range and depth, while delete_dimension_group takes a range.',
    ),
  slicers: z
    .array(Slicer)
    .optional()
    .describe(
      'The slicers on this sheet; absent when there are none. Each carries the slicerId used by update_slicer_spec.',
    ),
  drawings: z
    .array(Drawing)
    .optional()
    .describe('The drawings on this sheet. This field is read-only.'),
  embeddedImages: z
    .array(EmbeddedImage)
    .optional()
    .describe('The embedded images on this sheet. This field is read-only.'),
  merges: z
    .array(GridRange)
    .optional()
    .describe(
      'The merged ranges on this sheet; absent when there are none. Each merge renders only its upper-left value.',
    ),
});

/**
 * A spreadsheet: the top-level container, identified by `spreadsheetId`, holding
 * properties and one or more sheets. This projection carries metadata and the
 * sheet-level collections (filters, protected ranges, conditional format
 * rules, banded ranges, ordered dimension groups, slicers, drawings,
 * embedded images, and merged ranges). Grid data
 * (per-cell formatting, validation, and notes) is never carried. Cell values flow
 * through the values operations as plain 2D
 * arrays, and update_cells writes structured cell content.
 *
 * @see https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets#Spreadsheet
 * @see https://developers.google.com/workspace/sheets/api/guides/concepts
 */
export const Spreadsheet = z.object({
  spreadsheetId: z.string().describe('The ID of the spreadsheet.'),
  spreadsheetUrl: z.string().optional().describe('The url of the spreadsheet.'),
  properties: SpreadsheetProperties.optional().describe('Overall properties of the spreadsheet.'),
  sheets: z
    .array(Sheet)
    .optional()
    .describe(
      'Each sheet (tab) in the spreadsheet, in tab order: its properties plus its basic filter, filter views, protected ranges, conditional format rules, banded ranges, ordered row and column groups, slicers, drawings, embedded images, and merged ranges.',
    ),
  namedRanges: z
    .array(NamedRange)
    .optional()
    .describe('The named ranges defined in the spreadsheet; absent when there are none.'),
});

export type Spreadsheet = z.infer<typeof Spreadsheet>;

/**
 * The spreadsheet as a read returns it: the Spreadsheet projection plus the
 * two opt-in views only a read can request, comments with their sheet
 * anchors and grid data (each sheet's cells, as bounded CellData blocks).
 * Both are absent unless requested.
 */
export const SpreadsheetReadout = Spreadsheet.extend({
  comments: z.array(CommentThread).optional().describe('Comment threads when requested.'),
  sheets: z
    .array(
      Sheet.extend({
        commentAnchors: z
          .array(CommentAnchor)
          .optional()
          .describe('Cell ranges linked to threads by anchorId when comments are requested.'),
        data: z
          .array(GridData)
          .optional()
          .describe(
            'Grid data when requested: one block of cells per requested range on this sheet, in request order, or one block for the whole sheet when no range is requested.',
          ),
      }),
    )
    .optional()
    .describe('Each sheet in tab order with its properties and sheet-level collections.'),
});

export type SpreadsheetReadout = z.infer<typeof SpreadsheetReadout>;
