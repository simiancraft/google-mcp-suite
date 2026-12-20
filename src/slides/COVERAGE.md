# Slides tool coverage

Tracks what this server exposes against Google's surface, so gaps are visible.

This server exposes 5<!-- count:slides.operations --> operations: 4<!-- count:slides.tools --> from the Slides MCP toolset and 1<!-- count:slides.methods --> from the REST reference.

- MCP toolset reference: `https://developers.google.com/workspace/slides/api/reference/mcp`
- REST reference: `https://developers.google.com/workspace/slides/api/reference/rest`
- Discovery: `https://slides.googleapis.com/$discovery/rest?version=v1`

## `update_presentation` and the batchUpdate overlap

[`update_presentation`](https://developers.google.com/workspace/slides/api/reference/mcp/tools_list/update_presentation)
is Google's GA tool over REST
[`presentations.batchUpdate`](https://developers.google.com/workspace/slides/api/reference/rest/v1/presentations/batchUpdate).
The [handler](tools/update_presentation/handler.ts) forwards `presentationId`,
the `requests` array in the order given, and `writeControl` when supplied, in
one call. It returns `replies` in the order Google sends them.

### Why the raw contract ships

- It is the toolset's only write. Without it the server could read a deck
  and never change one.
- REST applies a batch atomically and answers each request in its position.
  Splitting a batch into one call per request would lose both guarantees, and
  `writeControl.requiredRevisionId` could no longer guard the whole edit.
- Google types `requests[]` and `replies[]` as Structs and points to the REST
  [request](https://developers.google.com/workspace/slides/api/reference/rest/v1/presentations/request)
  and [response](https://developers.google.com/workspace/slides/api/reference/rest/v1/presentations/response)
  pages for their shape. The [schema](tools/update_presentation/schema.ts)
  keeps each element an open JSON object, so a request kind Google adds later
  passes through without a change here. Google validates request contents;
  this server validates only the three documented top-level fields and the
  single `writeControl` field.

### Overlap with REST

The tool and the REST method are the same endpoint, so no
`presentations.batchUpdate` method ships under `methods/`. A REST alias would
carry the same body under a second name. Three differences from REST follow
from mirroring the MCP contract:

- **Output.** REST also returns `presentationId`, the post-write
  `writeControl`, and `commentUpdateState`. The MCP output documents only
  `replies`, so the tool returns only `replies`. To learn the new revision,
  call `read_presentation` with fields `["revisionId"]`.
- **Request kinds the MCP page lists and REST does not.** As read on
  2026-12-19, the tool page describes 50 request kinds and the v1 discovery
  document (revision 20261217) defines 49; 47 are common. `createAudio`,
  `updateAudioProperties`, and `importSlides` appear only on the tool page.
  This server forwards them unchanged and returns whatever REST answers. That
  answer has not been live-verified here.
- **Request kinds REST defines and the MCP page omits.** `deleteComment` and
  `deleteCommentReply` are in discovery and absent from the tool page. They
  pass through like any other Struct.

### Overlap with purpose-named edits

Sheets and Docs shipped purpose-named `batchUpdate` methods (`add_sheet`,
`insert_text`) before Google published a toolset, and keep them for their
strict inputs and per-edit hints. Slides starts from the GA toolset and ships
no purpose-named edit, so one tool reaches every request kind and none is
exposed twice. The cost is that a client cannot tell an additive batch from
a deleting one by the tool name or its hints; it must read the requests.

### Duplicate names and redundant exposure

- [`service.ts`](service.ts) builds the surface with
  `mergeOperations(tools, methods)`, which throws on a duplicate wire name.
  A method named `update_presentation` cannot ship beside the tool.
- A purpose-named edit added later belongs in `methods/` under its request
  type's name (`create_slide` for `CreateSlideRequest`), per the
  [naming rule](../../EXTENDING.md). Those names cannot collide with the tool.
  It would be a second route to the same endpoint, which
  [Sheets](../sheets/COVERAGE.md) accepts for a strict input, a focused
  result, and per-edit hints. None ships here.
- Do not alias the tool or dispatch by argument shape. One wire name maps to
  one contract and one replay policy.

### Annotation comparison

Each tuple lists **readOnlyHint, destructiveHint, idempotentHint, openWorldHint**
in that order (T = true, F = false). The first row is Google's published Tool
Annotations, transcribed verbatim. No service ships a raw batch method, so
the other rows apply the [suite rubric](../../EXTENDING.md) to one request
kind each, as a purpose-named method would carry it.

| Operation | Hints | Basis |
| --- | --- | --- |
| `update_presentation` | F T F T | Published on the tool page |
| `createSlide` alone | F F F F | Rubric: a create is additive and repeating it duplicates |
| `updateTextStyle` alone | F F T F | Rubric: an update overwrites fields and repeats safely |
| `deleteObject` alone | F T T F | Rubric: a removal |
| `createImage` alone | F F F T | Rubric precedent: Docs `insert_inline_image`, because Google fetches a caller-supplied URL |

- The published quad equals the least permissive rubric value for each hint
  across the request kinds: destructive because a batch can remove content,
  non-idempotent because a batch can create or insert, and open-world because
  a batch can make Google fetch an external URL.
- The rubric would give an update-only or removal-only batch an idempotent
  hint. The published hint is false for every batch, and this server keeps it.
- Slides differs from the Sheets comparison in
  [Sheets coverage](../sheets/COVERAGE.md), where Google publishes
  `update_spreadsheet` as non-destructive although a batch can delete.
- The idempotent hint is load-bearing. After a stale-credential failure the
  [server](../lib/server.ts) reloads credentials and replays only read-only
  or idempotent operations. `update_presentation` is neither, so the server
  returns the error and leaves the retry to the caller.
  [`operations.test.ts`](operations.test.ts) pins it in `nonIdempotent`, and
  the pin fails if the hint changes.
