# Slides server

The Slides server serves 4<!-- count:slides.tools --> operations from Google's
Slides MCP toolset and 1<!-- count:slides.methods --> from the REST reference. It
follows the structure established by [Gmail](../gmail/README.md) for the
[google-mcp-suite](../../README.md) pattern: verbs over `entities/` (nouns),
all zod, each an `operation()` from the shared [`lib`](../lib) and served by
`server()` over an [`auth`](../auth) client.

## Capabilities

5<!-- count:slides.operations --> operations cover presentation and page reads
(`read_presentation` and `read_slide_page`), page thumbnails
(`read_slide_page_thumbnail`), batched edits (`update_presentation`), and deck
creation (`create_presentation`). [CAPABILITIES.md](./CAPABILITIES.md) lists
each one; [COVERAGE.md](./COVERAGE.md) sets them against Google's surface.
