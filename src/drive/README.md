# Drive server

The Drive MCP server: Google's curated MCP toolset (13 tools, annotations
transcribed verbatim) plus the broader REST surface, in the same canary shape
proven by [Gmail](../gmail/README.md) for the
[google-mcp-suite](../../README.md) pattern: verbs over `entities/` (nouns),
all zod, each an `operation()` from the shared [`lib`](../lib) and served by
`server()` over an [`auth`](../auth) client.

## Capabilities

51 operations in total. The 13 MCP tools cover search and listing
(`search_files`, `list_recent_files`), metadata and permissions
(`get_file_metadata`, `get_file_permissions`), text and base64 content
(`read_file_content`, `download_file_content`), creation, copying, and sharing
(`create_file`, `copy_file`, `share_file`), blob revision uploads and revision listing
(`upload_file_revision`, `list_file_revisions`), and comment threads
(`add_comment_reply`, `resolve_comment_thread`).

The 38 REST methods cover copying open comments with a file
(`copy_file_with_comments`), file metadata and trash (`update_file`,
`trash_file`, `untrash_file`, `delete_file`, `empty_trash`), sharing
(`list_permissions`, `get_permission`, `create_permission`, `update_permission`, and
`delete_permission`), comments and replies (full CRUD), revisions,
shared drives, the changes feed (`get_start_page_token`, `list_changes`),
change notifications (`watch_changes`, `watch_file`, `stop_channel`), and the
account's `get_about`.

The trash is the reversible lane: `trash_file`/`untrash_file` round-trip, and
Drive purges trash after about 30 days; `delete_file` and `empty_trash`
bypass it permanently (the MCP `destructiveHint` marks every removal).
Content crosses the wire as text or base64 within a 25 MiB boundary.
The changes feed is read with page tokens the caller keeps: start from
`get_start_page_token`, read pages with `list_changes`, and save
`newStartPageToken` only after consuming the final page. The server stores no
tokens and runs no poller.

`watch_changes` and `watch_file` ask Google to POST to a public HTTPS
`address` when the changes feed or one file changes. You operate that
receiver; this server opens and stops channels and never receives or relays a
notification. Choose a new `channelId` for each channel and, optionally, a
`token`. The address must be HTTPS; the method refuses any other URL before
sending anything. Each POST has no body: match its `X-Goog-Channel-ID` and
`X-Goog-Channel-Token` headers to the channel, then read what changed with
`list_changes` from your saved checkpoint. A channel lasts one hour unless
`expiration` asks for longer (at most one day for a file, one week for the
feed) and is never renewed automatically; before the returned `expiration`,
open a replacement with a new `channelId`. Keep the returned `id` and
`resourceId`, and pass them to `stop_channel` as `channelId` and `resourceId`
to end delivery.

Larger media is deferred. See [`COVERAGE.md`](./COVERAGE.md).

The full, always-current operation list is
[`CAPABILITIES.md`](./CAPABILITIES.md), regenerated from the registries with
`bun run capabilities`. An MCP client discovers the live surface, with input
and output JSON Schema, from the server's `tools/list`.

## Layout (`src/drive/`)

```
index.ts        # server({ name, title, description, instructions, operations, client }); the bin entry
tools/          # Google's MCP toolset reference; registry.ts + one folder per tool
methods/        # REST-sourced ops the toolset omits; same construction
                #   <operation>/ index.ts + handler.ts + schema.ts + handler.test.ts
entities/       # PascalCase zod domain objects (File, Comment, SharedDrive, ...)
lib/            # projections (file, comment, revision, shared-drive, change, channel) +
                # the search-query translator (query) + the content boundary (content)
```

Scopes are not declared here; every account is authorized once for the
front-loaded union in [`auth`](../auth) (`config.ts` `SCOPES`).

## Run

Point your MCP client at one instance per account:

```json
{
  "mcpServers": {
    "drive-personal": {
      "command": "google-mcp-drive",
      "env": { "GOOGLE_MCP_ACCOUNT": "personal@example.com" }
    },
    "drive-work": {
      "command": "google-mcp-drive",
      "env": { "GOOGLE_MCP_ACCOUNT": "work@example.com" }
    }
  }
}
```

Or run it bare (debugging, smoke tests), bound by the same env var:

```sh
GOOGLE_MCP_ACCOUNT=personal@example.com google-mcp-drive        # serve
GOOGLE_MCP_ACCOUNT=personal@example.com google-mcp-drive auth   # authorize the account
```
