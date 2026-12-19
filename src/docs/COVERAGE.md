# Docs tool coverage

Tracks what this server exposes against Google's surface, so gaps are visible.

## MCP tools (`tools/`, <!-- count:docs.tools -->1<!-- /count -->)

[read_doc](https://developers.google.com/workspace/docs/api/reference/mcp/tools_list/read_doc)
returns a `content` Struct. Google leaves its keys open. We preserve the
`documents.get` JSON for all tabs and add `content.comments` from all pages
of Drive `comments.list` only when `commentsIncluded` is true. Google labels
this option Developer Preview. Use `get_document` for indexed text blocks
and selectable suggestion views. Edits remain curated REST methods.
`update_doc` is not exposed.

| Operation | Read-only | Destructive | Idempotent | Open-world |
| --- | --- | --- | --- | --- |
| `read_doc` | true | false | true | true |
| `get_document` | true | false | true | false |
| `get_document_comments` | true | false | true | false |
| `get_document_suggestions` | true | false | true | false |

The MCP tool follows Google's published open-world hint. The REST methods
use the suite rubric for reads bound to the account's data.

- REST reference: `https://developers.google.com/workspace/docs/api/reference/rest`
- Discovery: `https://docs.googleapis.com/$discovery/rest?version=v1`

## Methods: REST reference (`methods/`, <!-- count:docs.methods -->57<!-- /count -->)

Three methods use `documents.get` to read document content, comments, or suggestion threads.
One uses `documents.create` to create a document. The other 53 methods each send
one `documents.batchUpdate` request through [`lib/batch.ts`](./lib/batch.ts).

The Discovery `Request` schema (revision 20261217) is a union of 53 request
types. All 53 ship, each as exactly one method named for its request in
snake_case (`insertComment` is `insert_comment`), and none remain. That count
includes the five comment requests (`insertComment`, `addCommentReply`,
`updateCommentPost`, `deleteCommentReply`, and `deleteComment`), each once.
The <!-- count:docs.methods -->57<!-- /count --> methods are those 53 plus the four that never call
`documents.batchUpdate`.

Each edit accepts an optional `writeControl` with a write mode, a revision ID,
or both. Set `writeMode` to `SUGGEST` to propose changes. Normal edits are the
default (`EDIT` or `WRITE_MODE_UNSPECIFIED`). For revision control, choose either
`requiredRevisionId` (require the latest revision) or `targetRevisionId`
(merge changes since a recent revision). Revision errors propagate without
an unguarded retry. Successful edits return the new `revisionId` when supplied.
Each edit can also return the request's `suggestionResponse`.

`insert_comment` anchors plain text to a UTF-16 range and accepts an optional
`assigneeEmailAddress`. `delete_comment` removes a whole thread by `commentId`,
including all replies. All five comment writes report `commentUpdateState` when supplied.
Check it even if Docs returns no thread or post, since the batch can report
a comment failure without a reply.

| Resource | Implemented |
|----------|-------------|
| documents | `get_document`, `get_document_comments`, `get_document_suggestions`, `create_document` |
| documents.batchUpdate (suggestions) | `accept_suggestion` (`acceptSuggestion`) ⚠️, `reject_suggestion` (`rejectSuggestion`) ⚠️, `delete_suggestion` (`deleteSuggestion`) ⚠️ |
| documents.batchUpdate (comments) | `insert_comment` (`insertComment`), `add_comment_reply` (`addCommentReply`), `update_comment_post` (`updateCommentPost`), `delete_comment_reply` (`deleteCommentReply`) ⚠️, `delete_comment` (`deleteComment`) ⚠️ |
| documents.batchUpdate (tabs) | `add_document_tab`, `update_document_tab_properties`, `delete_tab` ⚠️ |
| documents.batchUpdate (dropdown definitions) | `create_dropdown_definition`, `update_dropdown_definition_properties`, `delete_dropdown_definition` ⚠️ |
| documents.batchUpdate (dropdown chips) | `insert_dropdown` (`insertDropdown`), `update_dropdown_properties` (`updateDropdownProperties`) |
| documents.batchUpdate (smart chips) | `insert_person`, `insert_rich_link` |
| documents.batchUpdate (text editing) | `insert_text`, `insert_date`, `replace_all_text` ⚠️, `delete_content_range` ⚠️ |
| documents.batchUpdate (styling) | `update_text_style`, `update_paragraph_style`, `update_named_style`, `create_paragraph_bullets`, `delete_paragraph_bullets` ⚠️ |
| documents.batchUpdate (document and section layout) | `update_document_style`, `insert_section_break`, `update_section_style` |
| documents.batchUpdate (tables) | `insert_table`, `insert_table_row`, `insert_table_column`, `delete_table_row` ⚠️, `delete_table_column` ⚠️, `update_table_row_style`, `update_table_column_properties`, `update_table_cell_style`, `merge_table_cells` ⚠️, `unmerge_table_cells` ⚠️, `pin_table_header_rows` |
| documents.batchUpdate (named ranges) | `create_named_range`, `delete_named_range` ⚠️, `replace_named_range_content` ⚠️ |
| documents.batchUpdate (headers and footers) | `create_header`, `create_footer`, `delete_header` ⚠️, `delete_footer` ⚠️ |
| documents.batchUpdate (page breaks, footnotes, and objects) | `insert_page_break`, `create_footnote`, `insert_inline_image`, `replace_image` ⚠️, `delete_positioned_object` ⚠️ |

Accepting a suggestion can remove document content, rejecting one discards
the proposed change, and deleting one removes the suggestion. Each targets a
single suggestion ID, so repeating the request cannot affect another suggestion.

`replace_all_text` matches literal text by default. Set
`containsText.searchByRegex` to `true` to use a regular expression.

⚠️ = destructive (`destructiveHint`): replaced and deleted text is gone (the
API has no undo), and `delete_paragraph_bullets` is a removal (the unlabel
precedent; the text itself is preserved). The text-editing writes are not
idempotent: a repeated `replace_all_text` grows the document whenever the
replacement reintroduces the match (replace `a` with `aa`), a repeated
`delete_content_range` deletes different content (indices shift), and
repeated inserts and creates duplicate (`insert_section_break` adds another
break, and its preceding newline, each time; the table inserts add another
table, row, or column each time). The table deletes follow the
`delete_content_range` precedent — destructive and not idempotent, since the
same cell location addresses a different row or column after each deletion —
and the merge pair is destructive with the API's own idempotence:
`merge_table_cells` concatenates cell text into the head cell, and
`unmerge_table_cells` leaves already-unmerged cells untouched. The styling
and layout updates (`update_text_style`, `update_paragraph_style`, `update_named_style`,
`update_document_style`, `update_section_style`, `update_table_row_style`,
`update_table_column_properties`, `update_table_cell_style`,
`pin_table_header_rows`) are idempotent: re-applying the same style, preset,
or removal is a no-op, and the update masks are derived from the provided
keys and explicit resets. Point-valued style fields take plain
numbers of points (PT is the API's only unit); the PT Dimension nesting is
built at the request boundary.

`update_text_style`, `update_paragraph_style`, and `update_table_cell_style`
accept `resetFields` alongside or in place of style values. Each entry names
a writable top-level style field. The request includes it only in the mask
to restore inheritance or the default (including removing a text link).
Omitted fields stay outside the mask. Document, section, row, and named
style updates remain set-only.

`update_section_style` accepts `pageNumberStart`, `flipPageOrientation`, and
`useFirstPageHeaderFooter` for each section the body range overlaps. Docs
rejects clearing these fields. They have no visible effect in pageless mode.

## Targeting tabs and segments

Use the `tabId` returned by `add_document_tab` to update the tab's properties
or delete it and its children. Ranges and locations default to the first tab.
Set `tabId` inside the range, table start, or chip location to select another tab.
For `insert_text`, `insert_date`, `insert_dropdown`, `insert_inline_image`, `insert_table`,
`insert_page_break`, `insert_section_break`, and `create_footnote`, a top-level
`tabId` goes into `location` with an index or `endOfSegmentLocation` without one.
`create_header` and `create_footer` require `sectionBreakIndex` with `tabId`
so both reach `sectionBreakLocation`.

Other writes accept request-level selectors.

- `update_dropdown_properties`, `update_document_style`, `update_named_style`, `delete_header`, `delete_footer`,
  `replace_image`, and `delete_positioned_object` accept `tabId` and default
  to the first tab.
- `replace_all_text`, `delete_named_range`, and `replace_named_range_content`
  accept `tabsCriteria.tabIds` and default to all tabs.

Ranges and locations accept a `segmentId` to address a header, footer, or
footnote. Segment content starts at index 0. `insert_date` and `insert_table`
support indexed insertion and appending in the body, headers, and footers.
A leading newline puts the table one index past the insertion point.

## The Document projection

`get_document` and `create_document` return **text with indices**: the
projection carries `documentId`, `title`, `revisionId`, and the body's
structural elements as `{ startIndex, endIndex, type, text }`, where indices
are zero-based UTF-16 code units (end-exclusive), paragraphs flatten to their
concatenated run text (non-text elements appear as one U+FFFC placeholder per
UTF-16 unit they occupy, so text length always equals the index span), tables
carry row and column counts plus their cell tree (`tableRows` of `cells`,
each cell's `content` recursing into the same structural-element shape, so
the text inside a cell — and inside a nested table — is targetable exactly
like body text), and an
element of an unknown structural kind keeps its indices and drops the rest.
The document's header, footer, and footnote segments project the same way,
keyed by the segmentId that writes address them with (their indices are
segment-relative and start at 0); empty segment maps stay absent.

By default or with `includeTabsContent: false`, `get_document` returns the
first tab's content at the document root. With `includeTabsContent: true`,
`tabs` and nested `childTabs` preserve display order. Each tab carries its
`tabId`, title, and the same body and segment projection under `documentTab`
when present. Body indices are local to each tab.

Both views expose `documentStyle` and `namedStyles.styles` when supplied.
Paragraphs in bodies, nested cells, and segments carry `paragraphStyle`
and ordered `textRuns` with `startIndex`, `endIndex`, `content`, and optional
`textStyle`. Dimensions are in points. Reads preserve supplied styles
without resolving inheritance.

Both views expose `inlineObjects` and `positionedObjects` by ID alongside
the body. Paragraphs in bodies, cells, and segments retain ordered
`inlineObjectElements` with an `inlineObjectId` and UTF-16 placeholder span,
plus `positionedObjectIds` for anchored objects. References survive absent
maps or missing entries. Object properties include embedded content, size,
and margins. Positioned objects also report layout and paragraph-relative
offsets when supplied.

`get_document` accepts `suggestionsViewMode` to read suggestions inline or
preview all suggestions accepted or rejected. Omission preserves Google's
access-based default. Text and indices reflect the requested view, and
the projection omits suggestion metadata.
For edits, read with `SUGGESTIONS_INLINE` before computing ranges.
[Preview indices can differ](https://developers.google.com/workspace/docs/api/how-tos/suggestions),
and indices shift as the document changes.

`get_document_comments` always sets `includeTabsContent: true` and projects
`Document.comments` and each tab’s `DocumentTab.commentAnchors`, including child tabs.

`get_document_suggestions` reads `Document.suggestions` via `documents.get` with
`includeTabsContent: true`, `commentsViewMode: COMMENTS_VIEW_MODE_INCLUDED`, and
`suggestionsViewMode: SUGGESTIONS_INLINE`. Each thread can include an ID, status,
text and HTML summaries, a head post, and replies in API order.

The Docs API also has **no delete and no list**: both are Drive's
(`files.delete`, `files.list`), outside this server's surface, and
`documents.create` accepts only a title (the API ignores any provided
content).

## Intentionally not exposed

- **The read-only style fields.** DocumentStyle's and SectionStyle's header
  and footer ids and `useCustomHeaderFooterMargins` are read-only (writing
  `marginHeader` or `marginFooter` flips the latter implicitly), and
  SectionStyle's `sectionType` is set at insertion, so none appear in the
  curated write entities.
- **The read-only table style fields.** TableCellStyle's `rowSpan` and
  `columnSpan` are read-only (they are reported by merges, not set), so they
  do not appear in the curated write entity.
- **Paragraph tab stops.** The REST API exposes `ParagraphStyle.tabStops`
  for reading only. No batch request sets tab stops (issue #251).
