# Docs tool coverage

Tracks what this server exposes against Google's surface, so gaps are visible.

**Docs remains methods-only.** This server shipped before Google published
its [Docs MCP toolset](https://developers.google.com/workspace/docs/api/reference/mcp),
which [reached GA](https://developers.google.com/workspace/release-notes) on 2026-11-24.
The REST-sourced `methods/` registry is the whole wire surface. There is no
`tools/` folder.

- REST reference: `https://developers.google.com/workspace/docs/api/reference/rest`
- Discovery: `https://docs.googleapis.com/$discovery/rest?version=v1`

## Methods: REST reference (`methods/`, 41)

The API has 3 methods; the third, `documents.batchUpdate`, is a union of 40
request types (per the Discovery doc; the reference page previews comment and
suggestion requests beyond it) and **is the entire editing surface**, so
unlike Sheets it cannot be deferred whole. The shipped posture: curated
request types as first-class operations, each wrapping `batchUpdate` with
exactly one request (`lib/batch.ts` is the shared wrapper): the three tab operations, the text-editing
trio, the two smart chip insertions, the styling five, the document-and-section-layout three, the table
eleven, the named-range three, the header-and-footer four, and the
break-footnote-and-object five.

| Resource | Implemented |
|----------|-------------|
| documents | `get_document`, `create_document` |
| documents.batchUpdate (tabs) | `add_document_tab`, `update_document_tab_properties`, `delete_tab` ⚠️ |
| documents.batchUpdate (smart chips) | `insert_person`, `insert_rich_link` |
| documents.batchUpdate (text editing) | `insert_text`, `replace_all_text` ⚠️, `delete_content_range` ⚠️ |
| documents.batchUpdate (styling) | `update_text_style`, `update_paragraph_style`, `update_named_style`, `create_paragraph_bullets`, `delete_paragraph_bullets` ⚠️ |
| documents.batchUpdate (document and section layout) | `update_document_style`, `insert_section_break`, `update_section_style` |
| documents.batchUpdate (tables) | `insert_table`, `insert_table_row`, `insert_table_column`, `delete_table_row` ⚠️, `delete_table_column` ⚠️, `update_table_row_style`, `update_table_column_properties`, `update_table_cell_style`, `merge_table_cells` ⚠️, `unmerge_table_cells` ⚠️, `pin_table_header_rows` |
| documents.batchUpdate (named ranges) | `create_named_range`, `delete_named_range` ⚠️, `replace_named_range_content` ⚠️ |
| documents.batchUpdate (headers and footers) | `create_header`, `create_footer`, `delete_header` ⚠️, `delete_footer` ⚠️ |
| documents.batchUpdate (page breaks, footnotes, and objects) | `insert_page_break`, `create_footnote`, `insert_inline_image`, `replace_image` ⚠️, `delete_positioned_object` ⚠️ |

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

`get_document` accepts `suggestionsViewMode` to read suggestions inline or
preview all suggestions accepted or rejected. Omission preserves Google's
access-based default. Text and indices reflect the requested view, and
the projection omits suggestion metadata.
For edits, read with `SUGGESTIONS_INLINE` before computing ranges.
[Preview indices can differ](https://developers.google.com/workspace/docs/api/how-tos/suggestions),
and indices shift as the document changes.

The Docs API also has **no delete and no list**: both are Drive's
(`files.delete`, `files.list`), outside this server's surface, and
`documents.create` accepts only a title (the API ignores any provided
content).

## Intentionally not exposed

- **The read-only style fields.** DocumentStyle's and SectionStyle's header
  and footer ids and `useCustomHeaderFooterMargins` are read-only (writing
  `marginHeader` or `marginFooter` flips the latter implicitly), and
  SectionStyle's `sectionType` is set at insertion, so none appear in the
  curated write entities. SectionStyle's `pageNumberStart`,
  `flipPageOrientation`, and `useFirstPageHeaderFooter`, whose updatability
  the reference leaves ambiguous, stay with issue #35.
- **The read-only table style fields.** TableCellStyle's `rowSpan` and
  `columnSpan` are read-only (they are reported by merges, not set), so they
  do not appear in the curated write entity.
- **The remaining `batchUpdate` request type** is `insertDate` (issue #35).
  `writeControl` (optimistic concurrency) and text tab stops ride with it.
- **Tabs and the rest of the recursive document tree.** `get_document` returns
  the legacy single-tab body view and omits `includeTabsContent` on
  `documents.get`. Tab management and `update_named_style` support tab IDs.
  Other edits lack tab selectors. The projection omits styles, inline objects,
  and positioned objects but includes table cell trees, headers, footers,
  and footnotes. Ranges and locations carry `segmentId`, so writes can
  address a header, footer, or footnote segment (whose content starts at
  index 0). `insert_table` supports indexed insertion and appending in
  the body, headers, and footers. A leading newline puts the table one
  index past the insertion point. Issue #36. The `tabsCriteria` on
  the named-range requests and the `tabId` on the image and
  positioned-object requests ride with the same tab work.

## Deferred

Tracked as issues, not missing by accident:

- **Curated `batchUpdate` expansion** (the remaining request type,
  write control, and the ambiguous section fields): issue #35.
- **Rich document structure in reads** (tabs, styles, and objects): issue
  #36 (table cell trees, header/footer/footnote segments, and segment
  addressing shipped).
