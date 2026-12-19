# Docs server

The Docs server combines Google's MCP tool `read_doc` with <!-- count:docs.methods -->57<!-- /count --> REST methods.
It follows the structure established by
[Gmail](../gmail/README.md) for the [google-mcp-suite](../../README.md)
pattern: verbs over `entities/` (nouns), all zod, each an `operation()` from
the shared [`lib`](../lib) and served by `server()` over an
[`auth`](../auth) client.

## Capabilities

<!-- count:docs.operations -->58<!-- /count --> operations cover document reads and creation (`read_doc`, `get_document`, `get_document_comments`, `get_document_suggestions`, and
`create_document`) and edits through `documents.batchUpdate`. You can edit
text, insert dates, and add person and rich-link smart chips. You can also
apply styles, update named styles, change page and section layout, manage
tabs, dropdown definitions and chips, tables, and named ranges, and work with headers, footers, footnotes,
and images.

Use `read_doc` with a `documentId` for document JSON under `content`, including
all tabs. Set `commentsIncluded` to `true` to include Drive comment threads
in `content.comments`. False or omitted skips the Drive read.

Use `add_document_tab` with optional `tabProperties` (title, parentTabId, index,
and iconEmoji). Pass the returned `tabId` and only the properties to change to
`update_document_tab_properties`. `delete_tab` removes the tab and its children.

`get_document` reads the first tab by default. Set `includeTabsContent` to
`true` to read the ordered `tabs` tree. Follow `childTabs` recursively and
read each tab's body and segments under `documentTab`.

Look up each paragraph's `inlineObjectElements[].inlineObjectId` in
`inlineObjects` and its `positionedObjectIds` in `positionedObjects` at the
document root or in the same `documentTab`. Inline spans index the U+FFFC
placeholders. Positioned objects anchor to the paragraph without taking
up text space. References can remain even when an object is missing.

Use `insert_comment` with `documentId`, plain-text `content`, and a UTF-16
`range` such as `{"tabId":"t.2","startIndex":1,"endIndex":6}`. Omit `tabId`
for the first tab or add `segmentId` for a header, footer, or footnote.
Supply `assigneeEmailAddress` to assign the comment. Check `commentUpdateState`
when present. Google can report `ALL_FAILED_UNKNOWN_REASON` without returning
a `commentThread`. A returned thread can include a head post and ordered replies.

For each post operation, pass `documentId` and exactly one of `commentId` or
`suggestionId`. Check `commentUpdateState` even when no post is returned.

- `add_comment_reply` takes `post.content` and returns the new `post` when available.
  On comments, set `post.commentAction` to `RESOLVE` or `REOPEN` with optional text,
  or use `post.assigneeEmail` with text to reassign an already assigned thread.
- `update_comment_post` takes `postId` and replacement `content` for your own
  comment head or reply. Docs rejects edits to suggestion heads.
- `delete_comment_reply` takes the `postId` of your own reply and leaves the thread
  intact. Docs rejects removal of replies with actions or assignments.

To delete an entire comment thread and all its replies, pass `documentId` and
`commentId` to `delete_comment`. Use `commentThread.commentId` from `insert_comment`
or the thread's `commentId` from `get_document_comments`. Check `commentUpdateState`
even when Docs returns no reply.

Look for `documentStyle` and `namedStyles.styles` alongside the body. Each
paragraph keeps its flattened `text` and exposes `paragraphStyle` and
`textRuns`. Use each run's UTF-16 range to target its `content`. A missing
`textStyle` means Docs supplied no run formatting.

With `includeTabsContent` enabled, each tab's `documentTab.dropdownDefinitions`
maps definition IDs to titles, options, and suggested property changes.
Use `create_dropdown_definition` with 2 to 50 options. Pass its
`dropdownDefinitionId` to `update_dropdown_definition_properties` or
`delete_dropdown_definition`. Use the same `tabId` throughout (default first tab).
To change options, supply the complete list and use `selectedOptionIdReplacements`
to map removed selections to surviving option IDs.

Pass the same `dropdownDefinitionId` to `insert_dropdown` with an optional
`selectedOptionId` (defaults to the first option). Supply `index` or omit it
to append. Use the returned `dropdown.dropdownId` as `dropdownId` with
`update_dropdown_properties` and set `dropdownProperties.selectedOptionId`.

In `get_document`, paragraph `dropdowns` carry the chip IDs, index spans,
`dropdownProperties`, and `suggestedDropdownPropertiesChanges` by suggestion ID.
Read the selected label from `dropdownProperties.displayValue`. Docs can return
a label that differs from the definition. Paragraph text keeps one U+FFFC per
UTF-16 unit occupied by the chip so label length never shifts edit offsets.

Edits by range or location default to the first tab. To target another tab,
set `tabId` inside the range or location, including
`tableStartLocation` and `endOfSegmentLocation`. For methods with an optional
`index`, pass `tabId` alongside `documentId` even when appending. For example,
`insert_text` with `{"documentId":"D","tabId":"t.2","text":"Notes"}` appends
to the body of tab `t.2`. For `create_header` and `create_footer`, supply
`sectionBreakIndex` with `tabId`.

You can also pass `tabId` to `update_document_style`, `update_named_style`,
`delete_header`, `delete_footer`, `replace_image`, or `delete_positioned_object`.

`replace_all_text`, `delete_named_range`, and `replace_named_range_content`
apply to **all tabs** by default. To limit a write to specific tabs, pass
`"tabsCriteria": {"tabIds": ["t.1", "t.2"]}` alongside `documentId`.

For `update_text_style`, `update_paragraph_style`, and `update_table_cell_style`,
use the style object to set values and the optional `resetFields` list to
restore inherited or default values. For example, pass `"resetFields": ["link"]`
with the document ID and range to remove a hyperlink. Add `"textStyle": {"bold": false}`
to turn off bold in the same edit. Omit a field from both to leave it out
of the update mask. Set or reset at least one field and name each field only once.

For `update_section_style`, supply a body range and a `sectionStyle` such as
`{"pageNumberStart": 17, "flipPageOrientation": true, "useFirstPageHeaderFooter": false}`.
This starts numbering at 17, swaps the page width and height, and disables
distinct first-page headers and footers in every overlapping section.
Omit a setting to leave it unchanged. These settings cannot be cleared and
have no visible effect in pageless mode.

Use `get_document_comments` with `documentId` and
`"commentsViewMode": "COMMENTS_VIEW_MODE_INCLUDED"` to read threads with inline
suggestions. Match each thread’s `anchorId` to the key in each tab’s
`commentAnchors` map to find all its ranges. Child tabs appear directly after
their parent in depth-first order. Multiple threads can share an anchor.
Use `COMMENTS_VIEW_MODE_DEFAULT_FOR_CURRENT_ACCESS` to follow your access level.
Suggestion previews require `COMMENTS_VIEW_MODE_OMITTED` (the default).

Use `get_document_suggestions` with a `documentId` to read suggestion IDs,
statuses, summaries, head posts, and ordered replies. The `suggestions` array
is empty when Docs returns no threads.

With a `documentId` and `suggestionId`, call `accept_suggestion` as an editor,
`reject_suggestion` as an editor or the suggestion author, or `delete_suggestion`
as the author. No prior read or write mode is required. Check the returned
`suggestionResponse` for the IDs Docs actually accepted, rejected, or deleted.

Use `suggestionsViewMode` on `get_document` to show suggestions inline or
preview the document with all suggestions accepted or rejected. Omit it to
use Google's default for your access level.

Body blocks carry zero-based UTF-16 index ranges. Before computing edit
ranges, re-read with `suggestionsViewMode` set to `SUGGESTIONS_INLINE`.
Preview indices can differ, and indices shift on every edit.

Replaced and deleted text is unrecoverable through the API (the MCP `destructiveHint`
marks both), and document deletion is Drive's `files.delete`, not part of
this surface. For details on reading tabs, table cells, and styles,
see [`COVERAGE.md`](./COVERAGE.md).

The full, always-current operation list is
[`CAPABILITIES.md`](./CAPABILITIES.md), regenerated from both registries with
`bun run capabilities`. An MCP client discovers the live surface, with input
and output JSON Schema, from the server's `tools/list`.

## Edit receipts

Each curated edit returns the `documentId` and, when supplied, the post-write
`revisionId`. If Docs reports a suggestion outcome for the request, the receipt
also includes `suggestionResponse` alongside any edit-specific fields such as
`headerId`. Its optional lists are `createdSuggestionIds`,
`updatedSummarySuggestionIds`, `deletedSuggestionIds`, `acceptedSuggestionIds`,
and `rejectedSuggestionIds`. An empty list stays empty. An omitted list means
Docs did not report it.

## Write modes and revision controls

Every curated edit accepts an optional `writeControl`. Pass
`{"writeControl":{"writeMode":"SUGGEST"}}` to propose changes. Omitting
`writeMode` or setting it to `EDIT` or `WRITE_MODE_UNSPECIFIED` applies normal edits.

With or without a write mode, you can supply one revision ID in the same
`writeControl` object. Use the `revisionId` from `get_document` or a previous edit.

- `{"writeControl":{"requiredRevisionId":"rev-1"}}` rejects the edit if the
  document has changed. Use this when indices depend on what you read.
- `{"writeControl":{"targetRevisionId":"rev-1"}}` lets Docs merge your edit
  with intervening changes. Docs can reject a target that is too old.

Omit both revision IDs to edit the latest revision. If Docs rejects a revision,
read the document again and recompute any ranges before retrying.

## Layout (`src/docs/`)

```
index.ts        # server({ name, title, description, instructions, operations, client }); the bin entry
tools/          # MCP tool registry and read_doc
methods/        # REST-sourced ops; registry.ts + one folder per method
                #   <method>/ index.ts + handler.ts + schema.ts + handler.test.ts
entities/       # PascalCase zod domain objects (Document, Range, ...)
lib/            # projections (document) + the single batchUpdate wrapper (batch)
```

For the split between tools and methods, see
[`COVERAGE.md`](./COVERAGE.md). Scopes are not declared here; every account
is authorized once for the front-loaded union in [`auth`](../auth)
(`config.ts` `SCOPES`).

## Run

Point your MCP client at one instance per account:

```json
{
  "mcpServers": {
    "docs-personal": {
      "command": "google-mcp-docs",
      "env": { "GOOGLE_MCP_ACCOUNT": "personal@example.com" }
    },
    "docs-work": {
      "command": "google-mcp-docs",
      "env": { "GOOGLE_MCP_ACCOUNT": "work@example.com" }
    }
  }
}
```

Or run it bare (debugging, smoke tests), bound by the same env var:

```sh
GOOGLE_MCP_ACCOUNT=personal@example.com google-mcp-docs        # serve
GOOGLE_MCP_ACCOUNT=personal@example.com google-mcp-docs auth   # authorize the account
```
