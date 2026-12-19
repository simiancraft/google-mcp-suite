# Drive server

The Drive MCP server: Google's curated MCP toolset (13 tools, annotations
transcribed verbatim) plus the broader REST surface, in the same canary shape
proven by [Gmail](../gmail/README.md) for the
[google-mcp-suite](../../README.md) pattern: verbs over `entities/` (nouns),
all zod, each an `operation()` from the shared [`lib`](../lib) and served by
`server()` over an [`auth`](../auth) client.

## Capabilities

47 operations in total. The 13 MCP tools cover search and listing
(`search_files`, `list_recent_files`), metadata and permissions
(`get_file_metadata`, `get_file_permissions`), text and base64 content
(`read_file_content`, `download_file_content`), creation, copying, and sharing
(`create_file`, `copy_file`, `share_file`), blob revision uploads and revision listing
(`upload_file_revision`, `list_file_revisions`), and comment threads
(`add_comment_reply`, `resolve_comment_thread`).

The 34 REST methods cover copying open comments with a file
(`copy_file_with_comments`), file metadata and trash (`update_file`,
`trash_file`, `untrash_file`, `delete_file`, `empty_trash`), exporting a
Google Workspace document to a local file (`export_file`), sharing
(`list_permissions`, `get_permission`, `create_permission`, `update_permission`, and
`delete_permission`), comments and replies (full CRUD), revisions,
shared drives, and the account's `get_about`.

The trash is the reversible lane: `trash_file`/`untrash_file` round-trip, and
Drive purges trash after about 30 days; `delete_file` and `empty_trash`
bypass it permanently (the MCP `destructiveHint` marks every removal).
Content crosses the wire as text or base64 within a 25 MiB boundary.
`export_file` keeps content off the wire by writing it to a path on the
server ([below](#export-to-a-local-path)). Both larger media and the changes
feed are deferred. See [`COVERAGE.md`](./COVERAGE.md).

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
lib/            # projections (file, comment, revision, shared-drive) + the
                # search-query translator (query) + the content boundary (content)
                # + the streaming write to a local destination (save)
```

Scopes are not declared here; every account is authorized once for the
front-loaded union in [`auth`](../auth) (`config.ts` `SCOPES`).

## Export to a local path

`export_file` exports a Google Workspace document (Docs, Sheets, Slides, and
the other types Drive can convert) to the format the caller names and writes
it to a file on the machine this server runs on. It is a suite extension
([#38](https://github.com/simiancraft/google-mcp-suite/issues/38)): Drive's
REST surface returns the exported bytes as the response body, which the
JSON-only MCP wire cannot carry, so the caller passes `savePath` and gets a
receipt back.

- **The path** is absolute, as this server process sees it. A client on
  another machine needs its own way to read that filesystem. The path goes
  through the shared guard (`permittedFilePath()`,
  [src/auth's README](../auth/README.md#file-paths)): the suite's credentials
  are always refused, and with `GOOGLE_MCP_FILES_DIR` set the path must
  resolve inside that directory. A directory is refused. All of that is
  checked before Drive is contacted. Missing parent directories are created.
- **The receipt** is JSON: `path` (the destination with symlinks resolved, the
  one the server wrote), `mimeType` (the format requested), and `size` (the
  bytes written). No content is returned.
- **The format** is any export MIME type Drive supports for the document's
  type ([Export MIME types](https://developers.google.com/workspace/drive/api/guides/ref-export-formats)),
  for example `application/pdf` or
  `application/vnd.openxmlformats-officedocument.wordprocessingml.document`.
- **The limit** is Drive's: exported content is at most 10 MB, and Drive
  refuses a larger export. The suite's 25 MiB inline cap does not apply,
  because the bytes stream to disk.
- **Completion.** The server writes to a new file beside the destination
  (`.google-mcp-<uuid>.part`) and renames it over `savePath` once the whole
  export has arrived. A file already at `savePath` is replaced only then.
  If the export fails or is interrupted, the new file is removed, `savePath`
  is left as it was, and the call returns an error, not a receipt. If the
  server process is killed mid-transfer, the `.part` file can remain.

For content inline in the response, use `read_file_content` (text) or
`download_file_content` (base64).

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
