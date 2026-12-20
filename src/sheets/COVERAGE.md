# Sheets tool coverage

Tracks what this server exposes against Google's surface, so gaps are visible.

This server shipped before Google published
its [Sheets MCP toolset](https://developers.google.com/workspace/sheets/api/reference/mcp),
which [reached GA](https://developers.google.com/workspace/release-notes) on 2026-11-24.
The server merges [tools](tools/registry.ts) and [methods](methods/registry.ts).
It currently ships all 9<!-- count:sheets.tools --> GA tools (`get_values`, `get_spreadsheet`, `update_spreadsheet`, `update_values`, `update_formulas`, `insert_dimension`, `append_values`, `batch_clear_values`, and `copy_sheet_to_another_spreadsheet`) and 82<!-- count:sheets.methods --> REST methods.
Issue #76 tracks reconciliation with the Sheets toolset.

- MCP toolset reference: `https://developers.google.com/workspace/sheets/api/reference/mcp`
- REST reference: `https://developers.google.com/workspace/sheets/api/reference/rest`
- Discovery: `https://sheets.googleapis.com/$discovery/rest?version=v4`

## Tools: MCP toolset (`tools/`, 9<!-- count:sheets.tools --> operations)

### `get_spreadsheet`

[`get_spreadsheet`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/get_spreadsheet)
is Google's GA tool over REST
[`spreadsheets.get`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/get).
The [handler](tools/get_spreadsheet/handler.ts) sends one call and returns
the REST `Spreadsheet` resource under `content`, unprojected. The REST
method that held this name is served as `rest_get_spreadsheet`, with its
arguments, projection, and hints unchanged (see
[Wire migration](#wire-migration)).

- **Defaults.** The ID alone sends no mask, no grid flag, and no comment
  mode. REST's documented defaults then apply: data within grids is not
  returned, and comments are omitted (`COMMENTS_VIEW_MODE_OMITTED`).
- **`includeGridData`.** Forwarded as given. With `true`, each sheet carries
  `data`: every cell of every sheet, or the cells of the requested ranges.
  The cells are REST's `CellData`, not the bounded readout
  `rest_get_spreadsheet` projects.
- **`ranges`.** Forwarded as given and in order (A1 or R1C1 notation), with
  or without grid data. REST returns only the portions of the spreadsheet
  that intersect them.
- **`fields`.** The tool takes a list of field-mask paths. The handler joins
  them with commas into REST's one `fields` parameter, and an empty list
  sends no mask. REST ignores `includeGridData` when a mask is set (the
  `spreadsheets.get` page says so), so a masked read returns cells only
  where the mask names `sheets.data` paths. The handler still forwards the
  flag beside a mask, so the request carries what the caller asked for.
- **`commentsIncluded`.** `true` sends
  `commentsViewMode=COMMENTS_VIEW_MODE_INCLUDED`; `false` or omitted sends no
  mode. The handler adds no comment paths to a caller's mask.
- **Comments on a real spreadsheet.** Observed on 2026-12-20 against a
  spreadsheet holding one comment thread. An unmasked read with
  `commentsIncluded: true` returned the thread in `comments` and the
  anchored sheet's `commentAnchors`. A mask that named no comment path
  (`sheets.properties.title`) returned neither, so the mask decides. A mask
  naming `comments` and `sheets.commentAnchors` returned both. The same
  mask without `commentsIncluded` was refused by REST: "Field mask may not
  contain comment-specific fields if comments are not requested". To read
  comments through a mask, name both paths and set `commentsIncluded`.
- **Schemas and description.** Google's served schema types `content` as an
  open Struct and requires no member; the [schema](tools/get_spreadsheet/schema.ts)
  mirrors both. The input is strict, so the REST method's `commentsViewMode`
  is refused here. The description is the reference page's text in the
  line structure Google's server sends in `tools/list`; the two carried the
  same words when both were read on 2026-12-20. Field descriptions are the
  served ones without their leading `Required.` and `Optional.` markers.
- **Hints.** The four hints are Google's published ones (see
  [Annotation comparison](#annotation-comparison)): a read-only, idempotent,
  open-world read. `rest_get_spreadsheet` keeps the rubric's closed-world
  read.

### `update_spreadsheet`

[`update_spreadsheet`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/update_spreadsheet)
is Google's GA tool over REST
[`spreadsheets.batchUpdate`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate).
The [handler](tools/update_spreadsheet/handler.ts) sends one call carrying
`requests` unchanged and in order, plus `writeControl` when supplied, and
returns the REST response under `content`. A rejection from Google reaches
the caller as the error envelope. It is served beside the purpose-named
methods, which keep their names, arguments, results, and hints (see
[Keep both editing paths](#keep-both-editing-paths)).

- **Requests.** Google's served schema types each `requests[]` item as an
  open Struct, so the [schema](tools/update_spreadsheet/schema.ts) keeps each
  item an open object and Google validates it; the wrapper and `writeControl`
  are strict. This is the one open input object in the Sheets surface,
  pinned by path in [operations.test.ts](operations.test.ts). The tool's
  description lists the 74 request kinds of the REST `Request` union, so the
  tool also reaches the kinds no purpose-named method sends. Observed on a
  disposable spreadsheet on 2026-12-20: Google refused an empty item
  (`Invalid requests[0]: No request set.`), a misspelled kind, a misspelled
  nested field, and two kinds in one item, and a refused batch applied none
  of its requests. Because Google refuses an empty item, the server adds no
  check of its own on an item's keys.
- **Description.** The description transcribes the tool's reference page.
  The description Google's server sends in `tools/list` differed from that
  page in two kinds when both were read on 2026-12-20:
  `updateDimensionProperties` and `setDataValidation` carry extra fields in
  the served text.
- **`content.status`: not yet observed.** Google's page describes `content`
  as the batchUpdate response "plus a `status` field" and gives the field no
  type, values, or failure behaviour. REST, this server's transport, returns
  no such field, so the server produces none. This is a pending observation,
  not a verdict that the field is absent or unneeded:
  [#461](https://github.com/simiancraft/google-mcp-suite/issues/461) tracks
  observing it once the Sheets MCP API is enabled on the OAuth client's
  project. That observation does not gate the tool. `content` is an open
  record, so adding the field later is additive.
- **`writeControl`.** Only the MCP tool page and Google's served schema
  define `writeControl.requiredRevisionId`. The REST reference, the discovery
  document (revision 20261215), and the installed client's request type do
  not carry it. The handler adds it to the request body, and the REST
  endpoint accepts a body that carries it. Forwarding is what has been
  verified; enforcement has not. On 2026-12-20 the endpoint applied every
  write tried: one naming a made-up ID, ones naming the newest and the oldest
  Drive revision ID and the Drive file version, and one with an empty
  `writeControl`. No source for a genuine Sheets revision ID was found, so
  whether the endpoint refuses a stale one is unknown. Do not rely on it to
  guard against a concurrent edit.
- **Hints.** The four hints are Google's published ones (see
  [Annotation comparison](#annotation-comparison)). Google does not mark the
  tool destructive, although a batch can delete.

### `get_values`, `update_values`, and `update_formulas`

[`get_values`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/get_values)
is Google's GA tool over REST
[`spreadsheets.values.get`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/get).
[`update_values`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/update_values)
and
[`update_formulas`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/update_formulas)
are its two GA tools over REST
[`spreadsheets.values.update`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/update).
Each takes `spreadsheetId`, one `range`, and, for the writes, one grid. None
takes a REST option; a call that passes one is refused by name before any
request is sent. The REST methods that held the first two names are served as
`rest_get_values` and `rest_update_values` (see [Wire migration](#wire-migration)).

- **`get_values`.** The [handler](tools/get_values/handler.ts) sends the ID
  and the range alone, so REST's defaults apply: rows are the major dimension
  and cells render as `FORMATTED_VALUE`, each as the sheet displays it. It
  returns `range` and `values`; `values` is absent for an empty range, and rows
  may be ragged. The page's `ValueRange` has no `majorDimension`, so the output
  carries none. Unformatted values, formula source, and reads by column stay
  with `rest_get_values`.
- **`update_values` writes literals.** The page names no input option, and
  REST refuses a write without one. The [handler](tools/update_values/handler.ts)
  sends `RAW`, so every value is stored as given and a string starting with
  `=` stays text. That is the split [Wire migration](#wire-migration) settled:
  `values` for literals, `formulas` for formulas. Which option Google's own
  server applies is not published and has not been observed, for the reason
  `content.status` has not ([#461](https://github.com/simiancraft/google-mcp-suite/issues/461)):
  the Sheets MCP API is not enabled on the OAuth client's project. If
  Google's server parses values as typed, a string such as a date is stored
  differently there than here.
- **`update_formulas` writes formulas only.** The
  [handler](tools/update_formulas/handler.ts) sends the grid as `values` under
  `USER_ENTERED`, the one option under which `spreadsheets.values.update`
  evaluates a string starting with `=`. REST accepts any typed entry under that
  option, so the [schema](tools/update_formulas/schema.ts) enforces the page's
  cell rule itself: a string starting with `=`, an empty string (clears the
  cell), or `null` (skips it). A number, a boolean, or any other string is
  refused before a request is sent. Google's served schema leaves a cell
  untyped, and whether Google's server refuses a literal is likewise
  unobserved. A written formula executes, so the formula hazards of
  `USER_ENTERED` apply to every call.
- **Output.** Both writes return the REST
  [`UpdateValuesResponse`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/UpdateValuesResponse)
  under `content`, as REST sent it. Their pages add "plus a `status` field"
  in the words `update_spreadsheet`'s page uses; it is omitted here on the
  same pending observation.
- **Descriptions.** Each description is the tool's reference page text, in
  the Markdown Google's server sent for the tool in `tools/list` on
  2026-12-20; the two agreed word for word.
- **Hints.** The four hints are Google's published ones. Google marks the
  read open-world and both writes non-idempotent, so the server never replays
  `update_values` or `update_formulas` after a credential refresh, as it does
  the idempotent `rest_update_values`.

### `insert_dimension` and `copy_sheet_to_another_spreadsheet`

[`insert_dimension`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/insert_dimension)
is Google's GA tool over one REST
[`InsertDimensionRequest`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/request#InsertDimensionRequest),
sent through `spreadsheets.batchUpdate`.
[`copy_sheet_to_another_spreadsheet`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/copy_sheet_to_another_spreadsheet)
is its GA tool over REST
[`spreadsheets.sheets.copyTo`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.sheets/copyTo).
The REST method that held the first name is served as `rest_insert_dimension`
(see [Wire migration](#wire-migration)). No method held the second name, so
`copy_sheet` keeps its own key and contract beside the tool.

- **`insert_dimension` takes the range flat.** `sheetId`, `dimension`,
  `startIndex`, and `endIndex` sit at the top level, beside the optional
  `inheritFromBefore`; REST nests the same four in `range`. The
  [handler](tools/insert_dimension/handler.ts) nests them again and sends one
  batch holding the one request, so the tool and `rest_insert_dimension` send
  the same body. Indexes are zero-based and the end is exclusive:
  `startIndex: 2, endIndex: 4` inserts two rows or columns before the third.
  `dimension` is `ROWS` or `COLUMNS`; the page's `DIMENSION_UNSPECIFIED`
  ("do not use") is not accepted, per the enum policy in
  [EXTENDING.md](../../EXTENDING.md). A call that passes `range` is refused by
  name before any request is sent.
- **Refusals.** The handler refuses, before any request is sent, the two
  calls `rest_insert_dimension` refuses for the same request: an `endIndex`
  not greater than `startIndex`, which names nothing to insert, and
  `inheritFromBefore: true` with `startIndex: 0`, which the page rules out
  ("the start index must be greater than 0"). The
  [schema](tools/insert_dimension/schema.ts) refuses a negative index. How
  Google's own server answers those calls has not been observed, for the
  reason `content.status` has not ([#461](https://github.com/simiancraft/google-mcp-suite/issues/461)).
- **`insert_dimension` output.** The batchUpdate response under `content`, as
  REST sent it: `spreadsheetId` and `replies`, which holds one empty object
  because an insert has no reply.
- **`copy_sheet_to_another_spreadsheet`.** The
  [handler](tools/copy_sheet_to_another_spreadsheet/handler.ts) calls
  `spreadsheets.sheets.copyTo` on the source `spreadsheetId` and `sheetId`,
  with `destinationSpreadsheetId` as the body, and returns the new sheet's REST
  [`SheetProperties`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/sheets#SheetProperties)
  under `content`, as REST sent it. `content.sheetId` identifies the new sheet
  in the destination spreadsheet, not the sheet that was copied.
- **`copy_sheet` beside it.** Both keys send the same REST call with the same
  three arguments. `copy_sheet` returns the curated `SheetProperties`
  projection at the top level and stays closed-world; the tool returns the
  whole REST object under `content` and carries Google's open-world hint.
  `copy_sheet` documents that the destination may be the source spreadsheet.
  The tool's page says "another spreadsheet" and states no rule for equal IDs;
  the handler adds no check of its own, and whether Google's server refuses
  equal IDs is unobserved.
- **`status`.** Both pages add "plus a `status` field" to `content`, in the
  words `update_spreadsheet`'s page uses; it is omitted here on the same
  pending observation.
- **Descriptions.** Each description is the tool's reference page text, in
  the Markdown Google's server sent for the tool in `tools/list` on
  2026-12-20; the two agreed word for word.
- **Hints.** The four hints are Google's published ones. Both tools are
  non-idempotent, as their REST methods are, so none of the four is replayed
  after a credential refresh. The open-world hint is the one difference.

### `append_values` and `batch_clear_values`

[`append_values`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/append_values)
is Google's GA tool over REST
[`spreadsheets.values.append`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/append),
and
[`batch_clear_values`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/batch_clear_values)
is its GA tool over REST
[`spreadsheets.values.batchClear`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchClear).
Neither takes a REST option; a call that passes one is refused by name before
any request is sent. The REST methods that held the two names are served as
`rest_append_values` and `rest_batch_clear_values` (see [Wire migration](#wire-migration)).

- **`append_values` appends literals.** The page names no input option, and
  REST refuses an append without one. The [handler](tools/append_values/handler.ts)
  sends `RAW`, the option `update_values` sends, so every value is stored as
  given and a string starting with `=` stays text. The toolset has no formula
  tool for appends as `update_formulas` is for writes, so a formula row, or
  text to be parsed as typed, goes through `rest_append_values` with
  `USER_ENTERED`. Which option Google's own server applies is not published
  and has not been observed, for the reason `content.status` has not
  ([#461](https://github.com/simiancraft/google-mcp-suite/issues/461)).
- **Where the rows land.** `range` is searched for a table, and the rows are
  written after its last row, one inner array per row. The tool takes no
  `insertDataOption`, so none is sent and REST applies its own default. The
  REST reference does not name that default (`OVERWRITE` is the first value
  of its enum), and it has not been observed here. A caller that must insert
  new rows sends `rest_append_values` with `INSERT_ROWS`.
- **`batch_clear_values`.** The [handler](tools/batch_clear_values/handler.ts)
  sends `ranges` unchanged and in order, in one call. The page sets no minimum
  on the list and neither does Google's served schema, so an empty list is
  forwarded, where `rest_batch_clear_values` refuses one.
- **Output.** Each returns the REST response under `content`, as REST sent
  it: `tableRange` and `updates` for the append, `clearedRanges` for the
  clear. Their pages add "plus a `status` field" in the words
  `update_spreadsheet`'s page uses; it is omitted here on the same pending
  observation.
- **Descriptions.** Each description is the tool's reference page text, in
  the Markdown Google's server sent for the tool in `tools/list` on
  2026-12-20; the two agreed word for word.
- **Hints.** The four hints are Google's published ones, the same tuple for
  both tools. Google marks the clear neither destructive, although it
  discards values, nor idempotent, although repeating it leaves the same
  state. A client that confirms a call by its destructive hint gets no such
  signal from `batch_clear_values`; `rest_batch_clear_values` keeps the hint.
  The server never replays either tool after a credential refresh, as it
  does the idempotent `rest_batch_clear_values`.

## Methods: REST reference (`methods/`, 82<!-- count:sheets.methods --> operations)

| Resource | Implemented |
|----------|-------------|
| spreadsheets | `rest_get_spreadsheet`, `get_spreadsheet_by_data_filter`, `create_spreadsheet`, `update_spreadsheet_properties` |
| spreadsheets (layout and dimensions) | `rest_insert_dimension`, `delete_dimension` ⚠️, `auto_resize_dimensions`, `update_dimension_properties`, `move_dimension`, `append_dimension`, `add_dimension_group`, `update_dimension_group`, `delete_dimension_group` ⚠️ |
| spreadsheets (comments) | `insert_comment`, `add_comment_reply`, `update_comment_post`, `delete_comment` ⚠️, `delete_comment_reply` ⚠️ |
| spreadsheets (named ranges) | `add_named_range`, `update_named_range`, `delete_named_range` ⚠️ |
| spreadsheets (formatting) | `repeat_cell`, `update_borders` |
| spreadsheets (banding) | `add_banding`, `update_banding`, `delete_banding` ⚠️ |
| spreadsheets (cell content, merges) | `update_cells` ⚠️, `merge_cells` ⚠️, `unmerge_cells` ⚠️ |
| spreadsheets (sorting and filters) | `sort_range`, `set_basic_filter`, `clear_basic_filter` ⚠️, `add_filter_view`, `update_filter_view`, `duplicate_filter_view`, `delete_filter_view` ⚠️ |
| spreadsheets (data operations) | `find_replace`, `delete_duplicates` ⚠️, `trim_whitespace` ⚠️, `text_to_columns` ⚠️, `auto_fill` ⚠️, `copy_paste` ⚠️, `cut_paste` ⚠️, `insert_range`, `delete_range` ⚠️, `randomize_range` |
| spreadsheets (conditional format rules) | `add_conditional_format_rule`, `update_conditional_format_rule`, `move_conditional_format_rule`, `delete_conditional_format_rule` ⚠️ |
| spreadsheets (data validation) | `set_data_validation`, `clear_data_validation` ⚠️ |
| spreadsheets (protected ranges) | `add_protected_range` ⚠️, `update_protected_range`, `delete_protected_range` ⚠️ |
| spreadsheets (charts and embedded objects) | `add_chart`, `update_chart_spec`, `update_embedded_object_position`, `update_embedded_object_border`, `delete_embedded_object` ⚠️ |
| spreadsheets (slicers) | `add_slicer`, `update_slicer_spec` |
| spreadsheets.values | `rest_get_values`, `rest_update_values`, `rest_append_values`, `clear_values` ⚠️, `batch_get_values`, `batch_update_values`, `rest_batch_clear_values` ⚠️, `batch_get_values_by_data_filter`, `batch_update_values_by_data_filter`, `batch_clear_values_by_data_filter` ⚠️ |
| spreadsheets.developerMetadata | `get_developer_metadata`, `search_developer_metadata`, `create_developer_metadata`, `update_developer_metadata`, `delete_developer_metadata` ⚠️ |
| spreadsheets.sheets | `copy_sheet`, `add_sheet`, `delete_sheet` ⚠️, `duplicate_sheet`, `update_sheet_properties` ⚠️ |

The batchUpdate-backed operations (`update_spreadsheet_properties` plus the
sheet management, layout and dimension, comment, named-range, developer-metadata,
formatting, banding,
cell-content, sorting, filter, data-operation, conditional-format,
data-validation, protected-range, embedded-object, and slicer rows)
are a curated subset of `spreadsheets.batchUpdate`'s 74 request types.
Each is one purpose-named operation wrapping exactly one request, cited
to that request type's anchor on the batchUpdate reference page. Two pages
split into more than one operation where the halves' annotations differ, the
same split Drive's `files/update` page gets: `SetDataValidationRequest` is
`set_data_validation` (rule required) and `clear_data_validation` (the
no-rule form, a removal), and `UpdateConditionalFormatRuleRequest`'s oneof
is `update_conditional_format_rule` (replace) and
`move_conditional_format_rule` (reorder, which also needs `sheetId`).
`set_data_validation` carries the three dropdown chip fields, each at its
REST level: `customUiMode` (`ARROW` or `CHIP`) on the rule,
`allowMultipleSelections` on its condition, and `dropdownStyle` (background
and text color) on each condition value. All three are optional, and a rule
that names none of them sends none. They are data validation fields, so the
`BooleanCondition` and `ConditionValue` that conditional format rules and
filters accept do not take them; they are transcribed from the Sheets
discovery document (revision 20261215), ahead of the reference pages. The
mask-deriving updates (`update_spreadsheet_properties`,
`update_sheet_properties`, `update_dimension_properties`,
`update_named_range`, `update_developer_metadata`, `update_protected_range`,
`update_filter_view`, `repeat_cell`,
`update_banding`, `update_embedded_object_position`, and
`update_embedded_object_border`, plus `update_slicer_spec`)
build their REST field mask
from the properties actually provided, so an untouched property is never
reset by a too-wide mask, and an empty update is refused rather than sent;
`update_filter_view` expands its structured range mask per provided subkey,
while its sort and filter specification arrays replace their complete lists.
A filter view has exactly one backing, however, so providing `range` or
`namedRangeId` detaches the other backing even though it was not provided.
`update_cells` derives its mask as the union of the fields its cells carry;
the REST request applies that mask to every written cell, so a masked field
a cell omits is cleared in that cell, which is why the operation is marked
destructive.
The index-addressed operations are not
idempotent: `delete_dimension`, `move_dimension`, and `delete_range` repeat onto whatever shifted
into their ranges, and `insert_range` repeats the insertion and shifts again,
and conditional format rules have no ID, so
`move_conditional_format_rule` and `delete_conditional_format_rule` repeat
onto whatever rule shifted into their index. `randomize_range` produces a new
order on every call, `cut_paste` has already cleared its source when repeated,
`copy_paste` can mutate an overlapping source, and `find_replace` can create
new matches when the replacement contains the find value, so those operations
are non-idempotent too. The chart operations carry all nine ordinary-grid
families: basic, pie, bubble, candlestick, org, histogram, waterfall, treemap,
and scorecard. The family-specific carrier decisions are exact:

- Basic charts carry chart type, legend position, axis position and title,
  domain data, series data, target axis and type, and header count. The decided
  exclusions are `compareMode`; domain `reversed`; axis `format`,
  `titleTextPosition`, and `viewWindowOptions`; series `colorStyle`,
  `lineStyle`, `pointStyle`, and `styleOverrides`; series `dataLabel` and
  `totalDataLabel`; and `stackedType`, `lineSmoothing`, `threeDimensional`, and
  `interpolateNulls`.
- Waterfall charts carry domain reversal, series data, modern column colors and
  labels, custom subtotals, trailing-subtotal visibility, stacking, first-value
  totals, and connector visibility. The decided exclusions are series
  `dataLabel`, `connectorLineStyle`, and `totalDataLabel`.
- Pie, bubble, candlestick, org, histogram, treemap, and scorecard charts carry
  all of their modern ordinary-grid REST fields. They have no family-specific
  exclusions. Deprecated `Color` aliases are not separate gaps because their
  replacement `ColorStyle` fields are carried.

The common `ChartSpec` carrier excludes the data-source-only
`dataSourceChartProperties`, `filterSpecs`, and `sortSpecs` fields. Its nested
`ChartData` carrier likewise excludes the data-source-only `groupRule`,
`aggregateType`, and `columnReference` fields. These are decided exclusions
with the data-source request family, not untracked chart cosmetics.
`update_chart_spec` replaces the whole spec, as the REST request does, so every
existing field outside these carriers is cleared by an update. Embedded-object
layout is separate:
`update_embedded_object_position` updates overlay fields behind a derived mask
and returns the projected new position (not idempotent: a newSheet move
creates a sheet with a newly chosen ID on every call), while
`update_embedded_object_border` updates its modern `colorStyle` border.

⚠️ = destructive (`destructiveHint`): the clears, banding and dimension-group
deletes, developer-metadata delete, and filter-view delete are removals, per the
annotation rubric in EXTENDING.md; `update_sheet_properties` is the one
destructive update: shrinking gridProperties' rowCount or columnCount
truncates the grid and discards the cells beyond the new bounds; and
`add_protected_range` is a destructive add under the rubric's
standing-side-effect cluster (the `create_filter` precedent): the protection
keeps restricting every collaborator not granted access. In the cell-content
and merges row, `merge_cells` discards every value but the upper-left of each merge,
`unmerge_cells` is a removal of the merge structure, and `update_cells`
clears masked fields in cells that omit them (and the uncovered remainder of
an explicit range). Other updates and appends are not destructive,
matching Google's own classification of `update_event` (overwriting values is
an update, not a removal); `valueInputOption` is required on every write
through the values methods because REST rejects those writes without it
(the batchUpdate-backed operations, `update_cells` included, have no such
field). Every operation here is closed-world (`openWorldHint: false`)
including the formula-bearing writes: a written formula can reach external
endpoints when the sheet later evaluates it (IMPORTDATA and friends, per
the formula hazards on those fields), but the hint tracks the operation's
own reach, uniformly with the values operations.

`delete_developer_metadata` can irreversibly remove every entry matching its
filter; the reply lists what was deleted, while the attached rows, columns,
sheets, and cell values remain. Metadata creation is additive and
non-idempotent because replay without an explicit ID creates another entry.
Metadata update is idempotent and applies one derived-mask change set to every
entry matching any filter.

The data-operation annotation judgments follow the same rubric explicitly.
`sort_range` and `randomize_range` reorder the row slices inside their
GridRanges (which may be column-bounded) and discard no content, so they are
non-destructive. `find_replace` overwrites matching text
with the replacement the caller supplied, like `rest_update_values`, so it is also
non-destructive. `delete_duplicates` removes rows; `trim_whitespace` discards
characters; `text_to_columns` can overwrite cells beside its one-column
source; `auto_fill` overwrites its computed destination; `copy_paste`
overwrites destination fields; and `cut_paste` both clears its complete source
and overwrites its destination, so those six operations are destructive.
`insert_range` is additive, while `delete_range` removes cells and is
destructive. Setting or updating filters changes visibility/sort state without
discarding content; clearing the basic filter and deleting a filter view are
the removal halves and are destructive.
`rest_get_values` is the read-back verification path for these content-transforming
operations because their batchUpdate replies return counts or metadata, not
the resulting cell data.

Exact dimension-property updates are non-destructive and idempotent.
`move_dimension` preserves the
rows or columns but is non-idempotent because its source is index-addressed;
`append_dimension` is additive and repeats another append. Adding a dimension
group is additive but can reshape overlapping group ranges and depths;
deleting one is a destructive removal and is non-idempotent because each call
decrements group depth over the range. `update_dimension_group` is a
non-destructive idempotent state update, though changing `collapsed` also
hides or reveals every dimension in that group. Banding add is additive,
banding update is a non-destructive idempotent masked property update, and
banding delete is an ID-addressed destructive removal. The embedded-object
position and border operations are non-destructive idempotent property
updates; the position operation exposes overlay move and resize plus both
object-sheet creation forms. Its field mask preserves omitted anchor, offset,
and size fields for overlay updates.
`UpdateDimensionPropertiesRequest.dataSourceSheetRange` remains outside the
curated surface with the data-source request families. The embedded-position
operation accepts `newPosition.sheetId` and `newPosition.newSheet` to create an
object sheet, as well as field-masked overlay moves and resizes.
Dimension-group add and delete replies are projected as all returned
`dimensionGroups` and fail loudly when Google omits that reply. Banding add
follows the add-with-reply precedent: it fails loudly without a returned
banded range and keeps the required add-reply `bandedRangeId` total when a
zero-valued ID is omitted.
Slicer add is additive and non-idempotent; its active criteria can change what
charts and pivot tables display without modifying source cells. Slicer spec
updates are non-destructive, idempotent, and masked per provided field. Moving
or resizing a slicer remains the embedded-object position operation.

Methods speak the REST vocabulary verbatim (`spreadsheetId`, `filterId`,
`bandedRangeId`, `dimensionGroup`, `objectId`, `newPosition`,
`valueInputOption`, `majorDimension`, `dateTimeRenderOption`); wire names
follow the suite's method naming (verb + resource noun):
`spreadsheets.values.batchGetByDataFilter` is
`batch_get_values_by_data_filter`.

## The Spreadsheet projection

`rest_get_spreadsheet`, `get_spreadsheet_by_data_filter`, and `create_spreadsheet`
return a lean projection (the GA tool `get_spreadsheet` reads the same
endpoint as `rest_get_spreadsheet` and returns the REST resource whole, so
nothing in this section limits it):
`spreadsheetId`, `spreadsheetUrl`, properties (title, locale,
timeZone, autoRecalc), and each sheet flattened to its properties (sheetId,
title, index, sheetType, gridProperties' four counts, hidden, tab color)
plus its sheet-level reactive collections: `basicFilter`, `filterViews` (each
carrying the stable `filterViewId` used directly by `update_filter_view` and as
the `filterId` for duplicate/delete), `protectedRanges` (each carrying
the ID the update and delete operations take) and `conditionalFormats` (in
rule order; the array position is the index the rule operations take),
`bandedRanges` (each with an optional ID or output-only reference), ordered
`rowGroups` and `columnGroups` (total range-and-depth readouts with no ID;
updates select by both while deletes take only a range), `slicers` (each with
the required `slicerId` used by `update_slicer_spec`), `drawings` (each with
its `drawingId`), `embeddedImages` (each with its `embeddedImageId`), and
`merges` (the merged ranges), plus the spreadsheet's named ranges.
Only `rest_get_spreadsheet` accepts `commentsViewMode`. It defaults to
`COMMENTS_VIEW_MODE_OMITTED`. With `COMMENTS_VIEW_MODE_INCLUDED`, `comments`
holds threads with their head posts, replies, IDs, and authors. Each sheet's
`commentAnchors` links threads by `anchorId` to a zero-based grid range.
Of the projected reads, only `rest_get_spreadsheet` accepts `ranges`; it and
`get_spreadsheet_by_data_filter` both accept `includeGridData`, and these
opt-ins are independent of `commentsViewMode`. `ranges` (A1 notation) is
forwarded as given and limits the read to the portions of the spreadsheet that
intersect it, so sheets outside every range are not returned.
`get_spreadsheet_by_data_filter` takes `dataFilters` instead (A1 ranges, grid
ranges, or developer-metadata lookups) and returns the portions of the
spreadsheet that intersect ranges matched by any filter. That scope holds only
when a filter matches: a `developerMetadataLookup` that is the only filter and
matches no metadata can return every sheet and, with `includeGridData: true`,
all populated cells of each (one block per sheet). This is the behavior of
`spreadsheets.getByDataFilter` itself, passed through unchanged; beside a
filter that does match, a non-matching lookup adds nothing. With
`includeGridData: true`, each sheet carries `data`: on `rest_get_spreadsheet`, one
block per requested range, in request order, or one block for the whole sheet
when no range is requested; on `get_spreadsheet_by_data_filter`, the matched
cells as blocks. A block is located by `startRow` and `startColumn` and holds
`rowData[].values[]`, a bounded `CellData` readout per cell (entered and
effective values, formatted value, note, hyperlink, data validation rule with
its dropdown chip fields, entered and effective formats bounded to the
`CellFormat` subset, and rich text runs); an empty cell is an empty object and a
blank row keeps its entry, so positions always hold. Both reads always
send a `fields` mask built from this projection's allowlist. A `fields`
selection overrides the REST `includeGridData` flag (a query parameter on
`spreadsheets.get`, a request-body field on `spreadsheets.getByDataFilter`),
so the mask selects the cell paths only when grid data is requested, and
omitted or `false` never returns cells.
Use either `drawingId` or `embeddedImageId` as the `objectId` for
`update_embedded_object_position`, `update_embedded_object_border`, or
`delete_embedded_object`. The
rule readout keeps its type fields as **open strings** rather than narrowed
enums: rules are addressed by index, so the readout must be total, and
dropping a rule over an unrecognized upstream value would silently renumber
every rule after it; the write path stays the closed enum. Filter-view readout
is likewise total at the collection level: every upstream view projects with
its required ID, and a table-backed view is retained while only its `tableId`
backing detail is omitted. Connected Sheets sort and filter carrier details
remain outside the write surface. Plain `spreadsheets.get` returns these
filters, banded ranges, dimension groups, slicers, drawings, and embedded images
directly on each Sheet resource;
no grid-data flag is required. Themes and the default
cell format are not carried, and grid data (per-cell values, formatting,
validation, notes) only on the `includeGridData` opt-in of `rest_get_spreadsheet`
or `get_spreadsheet_by_data_filter` above; cell values flow through the values operations
as plain `CellValue` (`string | number | boolean | null`) 2D arrays, and
`update_cells` writes structured cell content. The API
omits `values` entirely for an empty range, and rows may be ragged; the
schemas say so.

The Sheets API also has **no delete**: removing a spreadsheet is Drive's
`files.delete`, outside this server's surface.

## Intentionally not exposed

- **A raw `spreadsheets.batchUpdate` REST method, and purpose-named
  operations for every request type**: the endpoint's body is a union of 74
  request types (sheet management, formatting, charts, filters, ...). The raw
  batch ships once, as the GA tool `update_spreadsheet` above; a REST method
  would carry the same body under a second name. Transcribing the union does
  not fit the documentation-driven pattern; instead a curated subset ships as
  the purpose-named operations above (issue #27). What remains has no
  purpose-named operation, by decision, and is reachable only through
  `update_spreadsheet`, where Google validates it. The other entries in this
  list describe the purpose-named operations and the read projections. The
  kinds left out of the curated subset are
  the data-source and table request families; `AppendCellsRequest`,
  because `append_values` and `rest_append_values` cover ordinary appends and `update_cells` covers
  structured cell writes; `PasteDataRequest`, because the typed value,
  copy/cut, and text-to-columns operations avoid delegating delimiter or HTML
  parsing to the API; and pivot tables and chip runs within `CellData`.
- **CellData beyond cell content**: `update_cells` carries a curated
  `CellData` (value, note, format, text format runs, and hyperlinks via a
  run's link field or the cell-level textFormat.link). Pivot tables and chip
  runs are excluded by decision, and the data-source fields are not carried;
  per-cell `dataValidation` travels
  through `set_data_validation` instead; and the read-only fields
  (effective value and format, formatted value, hyperlink) are grid data,
  read through `rest_get_spreadsheet` or `get_spreadsheet_by_data_filter` with
  `includeGridData`.
- **Data-source condition variants**: `BooleanCondition` now carries
  `FILTER_EXPRESSION` for filter criteria, but still omits
  `TEXT_NOT_EQ` and `DATE_NOT_EQ`, which apply only to filters on data
  source (Connected Sheets) objects, a surface this server does not expose.
  `ProtectedRange`'s `tableId` backing is likewise not carried (tables are
  not part of this surface), and `requestingUserCanEdit` is output-only
  because REST marks it read-only (`protectedRangeId` is writable on add,
  and `add_protected_range` accepts it).
- **Connected Sheets/table filters and color sorts**: filter writes carry
  range- or named-range-backed views, ordinary-grid `columnIndex` filter
  specifications, hidden values, BooleanCondition, and modern RGB color
  criteria. The deprecated criteria map is read as a fallback but is not
  written. `tableId`, `dataSourceColumnReference`, and the Connected Sheets
  condition variants remain deferred with that surface. SortSpec carries
  `dimensionIndex` and `sortOrder`; deprecated raw colors and modern
  foreground/background color-style sorting are deferred rather than adding
  another mutually exclusive sort mode in this section.
- **`commentsViewMode` on `spreadsheets.getByDataFilter`** and the
  `excludeTablesInBandedRanges` parameter of both `spreadsheets.get` and
  `spreadsheets.getByDataFilter`: `get_spreadsheet_by_data_filter` carries
  `dataFilters` and `includeGridData` only. Comment threads and anchors are
  read with `rest_get_spreadsheet`; the tables parameter is not carried on either
  read (tables are not part of this surface).
- **Grid data beyond the bounded cell readout**: a projected grid read carries no row or
  column metadata, pivot tables, chip runs, data-source fields, borders,
  padding, rotation, text direction, hyperlink display type, or color alpha.

## Planned Sheets MCP integration (#76)

This server ships all 9<!-- count:sheets.tools --> GA tools below, described
under Tools above. The baseline is the 82<!-- count:sheets.methods -->
[REST methods](methods/registry.ts) pinned in [operations.test.ts](operations.test.ts).

### Keep both editing paths

Keep #27's purpose-named methods for individual edits. Their strict inputs,
focused results, and per-edit risk hints let clients validate and authorize
a specific action. The raw batch is exposed only as Google's `update_spreadsheet`
tool, which ships. Its published contract gives callers ordered requests, corresponding
replies, and optional `writeControl` across the batch. It forwards the whole batch
in one call, including requests outside the curated subset. Splitting it into
method calls would lose atomicity.

For example, let `r` be `{"sheetId":7,"dimension":"ROWS","startIndex":2,"endIndex":4}`.
These three calls insert two rows before row 3 in spreadsheet `s` (zero-based
start, exclusive end). Choose one.

- Raw GA `update_spreadsheet` (shipped) takes `{spreadsheetId: "s", requests: [{insertDimension: {range: r}}]}`.
- The [curated insert](methods/rest_insert_dimension/handler.ts), `rest_insert_dimension`, takes `{spreadsheetId: "s", range: r}` and confirms the spreadsheet ID.
- GA `insert_dimension` (shipped) takes `{spreadsheetId: "s", sheetId: 7, dimension: "ROWS", startIndex: 2, endIndex: 4}`. Move the four fields out of `range` without changing their values. Optional `inheritFromBefore` stays at the top level.

### Wire migration

The first column is the entire intersection of the GA toolset with the
methods this server shipped before it. When each tool lands, its exact name
is reserved for GA and the method is renamed in the same change. This breaks
callers that rely on the old name. Refresh
`tools/list` and switch to the second column to keep the existing arguments,
result, and hints unchanged. To adopt GA, keep the original name and follow
the last column. All calls retain `spreadsheetId`.

| GA tool, the name the method held | REST method | Status | To adopt GA |
| --- | --- | --- | --- |
| `get_values` | `rest_get_values` | Served | Send only the ID and `range`. Read `range` and `values`. Keep REST for major dimension and render options. |
| `get_spreadsheet` | `rest_get_spreadsheet` | Served | The ID alone still works. Select data with `includeGridData`, `fields`, `ranges`, and `commentsIncluded`. Read `content` in place of the curated Spreadsheet projection. |
| `update_values` | `rest_update_values` | Served | Send `range` and `values` for literals. For formulas use `update_formulas` with `range` and `formulas`. Drop `valueInputOption`, dimension, and response options. Read `content` for either write. |
| `append_values` | `rest_append_values` | Served | Send `range` and `values` only alongside the ID. Keep REST for input, dimension, insertion, and response options. Read append details from `content`. |
| `batch_clear_values` | `rest_batch_clear_values` | Served | Keep `ranges` and read the clear result under `content` instead of top-level `clearedRanges`. |
| `insert_dimension` | `rest_insert_dimension` | Served | Flatten `range` as above and consume `content` instead of the ID confirmation. |

What each of the six renames changed for an existing caller:

- **`get_values`.** A call that sent only the ID and `range` still succeeds.
  Its result no longer carries `majorDimension`, and the hint is now
  open-world. A call that sent `majorDimension`, `valueRenderOption`, or
  `dateTimeRenderOption` is refused, naming the key; send it to
  `rest_get_values` unchanged.
- **`get_spreadsheet`.** To keep the projection, call `rest_get_spreadsheet`
  with the same arguments (`spreadsheetId`, `ranges`, `includeGridData`, and
  `commentsViewMode`); nothing else changes. To adopt the tool, keep the name
  and `spreadsheetId`, `ranges`, and `includeGridData`; replace
  `commentsViewMode: "COMMENTS_VIEW_MODE_INCLUDED"` with
  `commentsIncluded: true` (the tool refuses `commentsViewMode`); and read the
  REST resource under `content`. A sheet's identity moves from
  `sheets[].sheetId` to `content.sheets[].properties.sheetId`, and grid blocks
  move from the bounded readout to REST `CellData` under
  `content.sheets[].data[]`. Pass `fields` to bound an unprojected read.
- **`update_values`.** `valueInputOption` was required, so every existing
  call carries it and is refused, naming the key; none is silently
  reinterpreted. Send the call to `rest_update_values` unchanged to keep its
  behavior, its result, and its replay after a credential refresh. To adopt
  GA, drop the options: a `RAW` write becomes `update_values`, and a
  `USER_ENTERED` write of formulas becomes `update_formulas`. A
  `USER_ENTERED` write that mixes formulas with literals, or that relies on
  parsing typed text into dates or numbers, has no single GA equivalent;
  keep it on `rest_update_values` or split it by range.
- **`append_values`.** `valueInputOption` was required, so every existing
  call carries it and is refused, naming the key; none is silently
  reinterpreted. Send the call to `rest_append_values` unchanged to keep its
  behavior and its result. To adopt GA, drop the options: a `RAW` append of
  rows becomes `append_values`, and its `tableRange` and `updates` are read
  under `content`. A `USER_ENTERED` append, an append by column, one with
  `insertDataOption`, or one that reads the appended values back has no GA
  equivalent; keep it on `rest_append_values`. The hint is now open-world.
- **`batch_clear_values`.** The arguments are the same two, so an existing
  call is not refused: it clears the same ranges, and the result moved. The
  cleared ranges are at `content.clearedRanges`, and a caller reading the
  top-level `clearedRanges` finds it absent. The name is no longer marked
  destructive or idempotent and is now marked open-world, so the server no
  longer replays the call after a credential refresh, and an empty `ranges`
  list is forwarded where it was refused. Send the call to
  `rest_batch_clear_values` unchanged to keep the top-level result, the
  destructive hint, the replay, and the refusal.
- **`insert_dimension`.** `range` was required, so every existing call
  carries it and is refused, naming the key; none is silently reinterpreted.
  Send the call to `rest_insert_dimension` unchanged to keep its arguments,
  its ID confirmation, and its closed-world hint. To adopt GA, move `sheetId`,
  `dimension`, `startIndex`, and `endIndex` out of `range` to the top level
  without changing their values, leave `inheritFromBefore` where it is, and
  read `content` (the batchUpdate response) in place of the top-level
  `spreadsheetId`. Both names refuse the same empty or reversed span and the
  same inheritance at index 0. The hint is now open-world; neither insert was
  or is replayed after a credential refresh.

The other three GA names are new, and all three ship: `update_spreadsheet`, `update_formulas`, and
`copy_sheet_to_another_spreadsheet`. In particular, `copy_sheet` stays available
alongside `copy_sheet_to_another_spreadsheet`, with its name, arguments, result,
and hints unchanged; no caller of it has to move. The target renames the six
methods listed above, keeps every other method's name, and serves all nine GA
tools. Use `mergeOperations(tools, methods)` so duplicates still throw.
Do not alias old names or dispatch by argument shape, since even identical
inputs can select different results and replay policies.

### Annotation comparison

Each tuple lists **readOnlyHint, destructiveHint, idempotentHint, openWorldHint**
in that order (T = true, F = false). The links give Google's Tool Annotations.
The REST column uses current names and the [suite rubric](../../EXTENDING.md).
All nine GA tools are served and carry the GA tuple in their rows.

| GA tool | GA | REST counterpart or analogue | REST |
| --- | --- | --- | --- |
| [`get_values`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/get_values) | T F T T | `rest_get_values` | T F T F |
| [`get_spreadsheet`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/get_spreadsheet) | T F T T | `rest_get_spreadsheet` | T F T F |
| [`update_spreadsheet`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/update_spreadsheet) | F F F T | No raw method. Compare `rest_insert_dimension` and `delete_dimension` | F F F F and F T F F |
| [`update_values`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/update_values) | F F F T | `rest_update_values` | F F T F |
| [`update_formulas`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/update_formulas) | F F F T | No dedicated method. Compare `rest_update_values` with `USER_ENTERED` | F F T F |
| [`insert_dimension`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/insert_dimension) | F F F T | `rest_insert_dimension` | F F F F |
| [`append_values`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/append_values) | F F F T | `rest_append_values` | F F F F |
| [`batch_clear_values`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/batch_clear_values) | F F F T | `rest_batch_clear_values` | F T T F |
| [`copy_sheet_to_another_spreadsheet`](https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/copy_sheet_to_another_spreadsheet) | F F F T | `copy_sheet` | F F F F |

- Google marks every tool open-world, even reads. The REST rubric treats
  these Sheets operations as closed-world, including copying between files.
  Transcribe all four published hints verbatim and retain the REST pins.
- Reads agree on the other three hints. Append, insert, and copy can add
  data again on repetition, so both surfaces mark them non-idempotent.
- REST treats overwriting values as repeatable and clearing as a repeatable
  removal. GA marks every write non-idempotent and none destructive, even
  a clear or a batch containing a deletion. A client deciding whether to
  confirm a raw batch must inspect its requests to detect such removals.
- The server uses idempotence to permit automatic replay after credential
  refresh. Switching value writes or clears to GA removes that permission.
