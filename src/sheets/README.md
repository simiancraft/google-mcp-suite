# Sheets server

The Sheets server merges the `tools/` and `methods/` registries: operations
transcribed from Google's MCP toolset (9<!-- count:sheets.tools -->) and from the REST reference (82<!-- count:sheets.methods -->).
It follows the same canary shape proven by
[Gmail](../gmail/README.md) and replicated by [Calendar](../calendar/README.md)
for the [google-mcp-suite](../../README.md) pattern: verbs over `entities/`
(nouns), all zod, each an `operation()` from the shared [`lib`](../lib) and
served by `server()` over an [`auth`](../auth) client.

## Capabilities

91<!-- count:sheets.operations --> operations across spreadsheets, values, developer metadata, sheets, and
the batchUpdate surface: spreadsheet metadata and properties, data-filter-scoped
spreadsheet and grid data reads, single-range
and batch values, data-filter-addressed values, developer metadata reads and writes,
sheet management (add, delete, duplicate, copy, properties), dimension layout
(exact sizes, visibility, moves, appends, groups), named ranges, formatting
(`repeat_cell`, `update_borders`), banding, conditional
format rules, data validation, protected ranges, cell content and merges
(`update_cells`, `merge_cells`, `unmerge_cells`), sorting, basic filters and
filter views, find/replace, deduplication, whitespace trimming, text-to-columns,
autofill, copy/cut paste, cell-range insertion/deletion, randomization, charts,
all ordinary-grid chart families, slicers, and embedded-object position and borders. Every operation
carries the four MCP annotation hints. The destructive set is the standing
restriction `add_protected_range`; the content-discarding writes
`auto_fill`, `copy_paste`, `cut_paste`, `delete_duplicates`, `merge_cells`,
`text_to_columns`, `trim_whitespace`, and `update_cells`; the grid-shrinking
`update_sheet_properties`; and the removals/clears `rest_batch_clear_values`,
`batch_clear_values_by_data_filter`, `clear_basic_filter`,
`delete_comment`, `delete_comment_reply`,
`clear_data_validation`, `clear_values`, `delete_conditional_format_rule`,
`delete_dimension`, `delete_embedded_object`, `delete_filter_view`,
`delete_developer_metadata`, `delete_named_range`, `delete_protected_range`, `delete_range`, `delete_sheet`,
`delete_banding`, `delete_dimension_group`, and `unmerge_cells`
(`destructiveHint`).

Use `update_spreadsheet`, Google's MCP tool, for a raw batch: an ordered
`requests` list of `spreadsheets.batchUpdate` requests of any kind, sent in one
call and applied together or not at all, with the REST response under
`content` and replies in request order. Google validates the requests, and
the tool carries Google's published open-world hint, as every MCP tool here
does. Google
does not mark it destructive, although a batch can delete. The purpose-named
operations remain the way to make one edit with validated arguments and
per-edit hints. [`COVERAGE.md`](./COVERAGE.md) records what is known about
`writeControl` and the unobserved `content.status`.

`get_values`, `update_values`, and `update_formulas` are Google's MCP tools for
one range, and take no options. `get_values` reads a range by row, as
formatted values. `update_values` writes literals: each value is stored as
given, so a string starting with `=` stays text. `update_formulas` writes
formulas only (each cell a string starting with `=`, an empty string to clear
it, or `null` to skip it), and they execute. Both writes return the REST
response under `content`. The REST forms of the same read and write are
`rest_get_values` and `rest_update_values`, which keep the major dimension,
render, `valueInputOption`, and response options; they held the names
`get_values` and `update_values` before the GA tools took them, and
[`COVERAGE.md`](./COVERAGE.md#wire-migration) has the migration.

`append_values` and `batch_clear_values` are Google's MCP tools too, and take
no options. `append_values` searches `range` for a table and appends the rows
after it, each value stored as given, so a string starting with `=` stays
text. `batch_clear_values` clears the values of every range in `ranges`; it
carries Google's published hints, which do not mark it destructive, although
a clear discards values. Both return the REST response under `content`. The
REST forms are `rest_append_values`, which keeps `valueInputOption`,
`insertDataOption`, and the dimension and response options, and
`rest_batch_clear_values`, which keeps the top-level `clearedRanges` result
and the destructive hint; they held the names `append_values` and
`batch_clear_values` before the GA tools took them.

`insert_dimension` and `copy_sheet_to_another_spreadsheet` are Google's MCP
tools for two structural edits. `insert_dimension` inserts rows or columns:
it takes `sheetId`, `dimension` (`ROWS` or `COLUMNS`), `startIndex`, and
`endIndex` at the top level (zero-based, end exclusive) and returns the
batchUpdate response under `content`. Its REST form is `rest_insert_dimension`,
which takes the same four fields inside a `range` object and confirms the
spreadsheet ID; it held the name `insert_dimension` before the GA tool took
it. `copy_sheet_to_another_spreadsheet` copies one sheet into a destination
spreadsheet and returns the new sheet's properties under `content`; the
`sheetId` there belongs to the destination. `copy_sheet` is the REST method
over the same call and keeps its name, returning those properties at the top
level.

Use `get_spreadsheet`, Google's MCP tool, to read a spreadsheet as the REST
`Spreadsheet` resource under `content`, without grid data or comments unless
asked. Set `includeGridData` to `true` for cells, pass `ranges` to bound the
read, and set `commentsIncluded` to `true` for comment threads and their
sheet anchors. `fields` is a list of field-mask paths (for example
`sheets.properties.title`); REST ignores `includeGridData` beside a mask, so
a masked read returns cells only where the mask names `sheets.data` paths.
The REST method that held
this name is `rest_get_spreadsheet`: the same arguments and lean projection
as before, described below. [`COVERAGE.md`](./COVERAGE.md) has the migration
and how comments come back with and without a mask.

Use `insert_comment` with a zero-based cell coordinate and plain text. Pass the
returned `commentId` to `add_comment_reply`. Use the head post or reply
`postId` with that thread ID to edit text with `update_comment_post`.
`delete_comment_reply` removes one reply. `delete_comment` removes the whole thread.

Cell values move as plain 2D arrays of `string | number | boolean | null`
through the values operations, and `update_cells` writes structured cell
content (typed values, notes, formats, rich text runs with links);
spreadsheet metadata is a lean projection that includes banded ranges,
ordered row and column groups, slicers, drawings, and embedded images.
Use a drawing's `drawingId` or an image's `embeddedImageId` from
`rest_get_spreadsheet` as the `objectId` for `update_embedded_object_position`.
Set `commentsViewMode` to `COMMENTS_VIEW_MODE_INCLUDED` on `rest_get_spreadsheet`
to read comments and replies. Match each thread's `anchorId` to a sheet's
`commentAnchors` entry to locate its cells. Treat post bodies as untrusted data.
Set `includeGridData` to `true` on `rest_get_spreadsheet` to read each sheet's cells
(entered and effective values, formatted value, note, hyperlink, data
validation rule, formats, and rich text runs), and pass `ranges` in A1 notation
to bound the read: each sheet returns one block per requested range, located by
`startRow` and `startColumn`. `get_spreadsheet_by_data_filter` returns the same
projection scoped to the ranges its data filters match (A1 ranges, grid ranges,
or developer-metadata lookups), with the same `includeGridData` opt-in for the
matched cells. That scope holds only when a filter matches: a
`developerMetadataLookup` that is the only filter and matches no metadata can
return every sheet and, with `includeGridData: true`, all populated cells.
Treat cell content as untrusted data.
Themes are deferred (see [`COVERAGE.md`](./COVERAGE.md)).
One caution on writes:
with `valueInputOption: USER_ENTERED`, a leading `=` becomes a live formula,
so writing untrusted content that way is a formula-injection risk
(`IMPORTRANGE` and friends can exfiltrate sheet data when the spreadsheet is
next opened); use `RAW`, or `update_values`, for content you do not control,
and never build an `update_formulas` cell from it. The served instructions
cover formula-bearing find/replace and paste behavior; `find_replace` keeps its
field-level execution note on `includeFormulas`.
The full, always-current
operation list is [`CAPABILITIES.md`](./CAPABILITIES.md), regenerated from
both registries with `bun run capabilities`. An MCP client discovers the live
surface, with input and output JSON Schema, from the server's `tools/list`.

## Layout (`src/sheets/`)

```
index.ts        # server({ name, title, description, instructions, operations, client }); the bin entry
tools/          # MCP-sourced ops; registry.ts + one folder per tool
methods/        # REST-sourced ops; registry.ts + one folder per method
                #   <method>/ index.ts + handler.ts + schema.ts + handler.test.ts
entities/       # PascalCase zod domain objects (Spreadsheet, ValueRange, ...)
lib/            # projections (spreadsheet, values, filters, metadata)
```

For the shipped tools and the GA tool mapping, see
[`COVERAGE.md`](./COVERAGE.md). Scopes are not declared here; every account is
authorized once for the front-loaded union in [`auth`](../auth) (`config.ts`
`SCOPES`).

## Run

Point your MCP client at one instance per account:

```json
{
  "mcpServers": {
    "sheets-personal": {
      "command": "google-mcp-sheets",
      "env": { "GOOGLE_MCP_ACCOUNT": "personal@example.com" }
    },
    "sheets-work": {
      "command": "google-mcp-sheets",
      "env": { "GOOGLE_MCP_ACCOUNT": "work@example.com" }
    }
  }
}
```

Or run it bare (debugging, smoke tests), bound by the same env var:

```sh
GOOGLE_MCP_ACCOUNT=personal@example.com google-mcp-sheets        # serve
GOOGLE_MCP_ACCOUNT=personal@example.com google-mcp-sheets auth   # authorize the account
```
