# Google Slides service plan (#151)

## Goal

Serve five operations per account over stdio and HTTP, with a green
`bun run check`, a working doctor probe, generated capabilities, usage and
coverage docs, and a completed live matrix. Cover all five Slides v1 methods.

## Domain context

Surveyed 2026-12-18 using the [MCP toolset](https://developers.google.com/workspace/slides/api/reference/mcp),
[REST index](https://developers.google.com/workspace/slides/api/reference/rest),
[v1 discovery](https://slides.googleapis.com/$discovery/rest?version=v1),
[Slides scopes](https://developers.google.com/workspace/slides/api/scopes), and
[OAuth scope list](https://developers.google.com/identity/protocols/oauth2/scopes#slides).
Re-read each linked page when implementing its schema.

1. Add `https://www.googleapis.com/auth/presentations` to the shared union
   and attribute it to the planned `slides.googleapis.com` entry together.
   Enable the API, update the consent screen, and refresh each account's
   grant before live verification. Bind identity through shared OAuth.
2. Page IDs are object IDs within a deck. Use targeted masks relative to
   the requested resource, preserve nested selections, and share the
   conversion to REST partial responses. Comments default off. Map
   `commentsIncluded` to `commentsViewMode` and check preview availability.
3. Thumbnail URLs are temporary. Return the URL and dimensions without
   downloading the image or logging the URL.
4. A batch can delete content. Preserve request and reply order, pass
   through Structs and revision controls, and never replay a failed write
   automatically. Explain overlap and differences from the REST annotation
   rubric in COVERAGE.md (#162, compare #76).
5. Creating a blank deck is separate from inserting a slide via
   `createSlide`. Discovery says creation ignores supplied content.

## Operation list

Keep MCP parameter names and copy each page's Tool Annotations verbatim.
Hint columns below use read-only, destructive, idempotent, and open-world
order. Each operation emits its linked source.

### tools/

| MCP page and wire name | REST mapping | Hints |
| --- | --- | --- |
| [read_presentation](https://developers.google.com/workspace/slides/api/reference/mcp/tools_list/read_presentation) | presentations.get with presentationId, fields[], and commentsIncluded. Wrap in content. | true, false, true, true |
| [read_slide_page](https://developers.google.com/workspace/slides/api/reference/mcp/tools_list/read_slide_page) | presentations.pages.get with the same options and pageId mapped to pageObjectId. Wrap in content. | true, false, true, true |
| [read_slide_page_thumbnail](https://developers.google.com/workspace/slides/api/reference/mcp/tools_list/read_slide_page_thumbnail) | presentations.pages.getThumbnail with presentationId and pageId as above. Flatten thumbnailProperties.mimeType and thumbnailProperties.thumbnailSize into query parameters. | true, false, true, true |
| [update_presentation](https://developers.google.com/workspace/slides/api/reference/mcp/tools_list/update_presentation) | presentations.batchUpdate with presentationId, requests[], and optional writeControl | false, true, false, true |

### methods/

Keep REST field names and apply the [EXTENDING.md](./EXTENDING.md) create
rubric. Creation is additive and repeating it can create another deck.

| Wire name | REST page and mapping | Hints |
| --- | --- | --- |
| create_presentation | [presentations.create](https://developers.google.com/workspace/slides/api/reference/rest/v1/presentations/create) with title and optional presentationId. Return the created identity. | false, false, false, false |

## Deferrals and exclusions

No Slides v1 method is deferred. The four MCP mappings need no duplicate
REST aliases or individual batch request tools ([#162](https://github.com/simiancraft/google-mcp-suite/issues/162)).
Listing, sharing, and deleting presentation files belong to Drive, including
[verification cleanup](https://github.com/simiancraft/google-mcp-suite/issues/166).

## Trees and commits

Before, the shared registries exist and there is no Slides directory.

```text
package.json, bun.lock
src/
  auth/config.ts
  doctor/services.ts
  host/services.ts
  suite/dispatch.ts
  drive/                 service pattern
```

After publication and plan removal, the affected paths include

```text
package.json, bun.lock, README.md, ADOPTING.md, AGENTS.md
EXTENDING.md, ADDING-A-SERVICE.md, PROVISIONING.md, .github/assets/slides.svg
src/
  auth/config{,.test}.ts
  doctor/services{,.test,.probe.test}.ts
  host/services.ts
  suite/dispatch.ts
  slides/
    service.ts, service.test.ts, index.ts, capabilities.ts, CAPABILITIES.md
    operation.ts, operations.test.ts, instructions{,.test}.ts
    README.md, COVERAGE.md, lib/, entities/ (as needed)
    tools/registry.ts, tools/{read_presentation,read_slide_page,read_slide_page_thumbnail,update_presentation}/
    methods/registry.ts, methods/create_presentation/
```

Every operation folder contains index.ts, schema.ts, handler.ts, and
handler.test.ts. Run `bun run check` for every code commit. For each operation
commit, capture exact stub parameters, parse outputs, pin source URLs,
counts, and all four hint sets, and regenerate capabilities.

| Commit or milestone | Additional gate |
| --- | --- |
| #160 plan | Review against both references |
| #160 dependency, scope, planned doctor entry, and empty service | Mock account binding, check drift, build, and list zero tools over stdio |
| #161 content reads, shared helpers, binder, and surface pins | Check masks, comments, and page selection |
| #162 batch update and overlap rationale | Check order, errors, revision controls, and replay classification |
| #163 thumbnail | Check defaults, enums, and dimensions |
| #164 deck creation | Check writable fields and returned ID |
| #165 implement doctor probe and publish bin, dispatcher, and host together | Check probe errors and parity, smoke both transports, and run live doctor |
| #166 live matrix | Verify every row and cleanup before docs |
| #167 documentation and served instructions | Check links, counts, initialize response, and clean capabilities regeneration |
| #167 separate plan deletion | Check for stale references and run the full gate |

## Verification checklist

- [ ] Verify offline tests, 100% coverage, and five operations on the wire.
- [ ] Verify consent, API enablement, and doctor for each configured account.
- [ ] Open the matrix issue and tick unit and live boxes with dated IDs.
      Use StdioClientTransport and GOOGLE_MCP_ACCOUNT to create a disposable
      deck, update it, and verify all three reads. In a finally block delete
      only that deck via Drive and confirm absence even after failure.
- [ ] Update service and suite docs, matrix links, totals, icon, and metadata.
- [ ] Delete this plan in its own final commit.
