# Drive server

The Drive MCP server: Google's curated MCP toolset (13<!-- count:drive.tools --> tools, annotations
transcribed verbatim) plus the broader REST surface, in the same canary shape
proven by [Gmail](../gmail/README.md) for the
[google-mcp-suite](../../README.md) pattern: verbs over `entities/` (nouns),
all zod, each an `operation()` from the shared [`lib`](../lib) and served by
`server()` over an [`auth`](../auth) client.

## Capabilities

56<!-- count:drive.operations --> operations in total. The 13<!-- count:drive.tools --> MCP tools cover search and listing
(`search_files`, `list_recent_files`), metadata and permissions
(`get_file_metadata`, `get_file_permissions`), text and base64 content
(`read_file_content`, `download_file_content`), creation, copying, and sharing
(`create_file`, `copy_file`, `share_file`), blob revision uploads and revision listing
(`upload_file_revision`, `list_file_revisions`), and comment threads
(`add_comment_reply`, `resolve_comment_thread`).

The 43<!-- count:drive.methods --> REST methods cover creating a file from a local path by resumable
upload (`create_file_from_path`), replacing a blob's content from one
(`update_file_from_path`), copying open comments with a file
(`copy_file_with_comments`), file metadata and trash (`update_file`,
`trash_file`, `untrash_file`, `delete_file`, `empty_trash`), exporting a
Google Workspace document to a local file (`export_file`), long-running
downloads to a local file (`download_file`, `get_operation`), sharing
(`list_permissions`, `get_permission`, `create_permission`, `update_permission`, and
`delete_permission`), comments and replies (full CRUD), revisions,
shared drives, the changes feed (`get_start_page_token`, `list_changes`),
change notifications (`watch_changes`, `watch_file`, `stop_channel`), and the
account's `get_about`.

The trash is the reversible lane: `trash_file`/`untrash_file` round-trip, and
Drive purges trash after about 30 days; `delete_file` and `empty_trash`
bypass it permanently (the MCP `destructiveHint` marks every removal).
Content crosses the wire as text or base64 within a 25 MiB boundary.
`create_file_from_path` and `update_file_from_path` go past it, for new files
and for existing blobs, by reading a path on the server
([below](#upload-from-a-local-path)), and `export_file` keeps an export
off the wire by writing it to one ([below](#export-to-a-local-path)).
`download_file` and `get_operation` do the same for Google Vids video and for
blobs of any size ([below](#download-to-a-local-path)). The changes feed is read with page tokens the caller keeps: start from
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

What this server exposes versus Google's full surface is mapped in
[`COVERAGE.md`](./COVERAGE.md).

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
                # + the resumable upload from a local path (upload) + the streaming
                # write to a local destination (save) + the long-running download
                # that uses it (download)
```

Scopes are not declared here; every account is authorized once for the
front-loaded union in [`auth`](../auth) (`config.ts` `SCOPES`).

## Upload from a local path

`create_file_from_path` creates a Drive file from a file on the machine this
server runs on. It is a suite extension
([#38](https://github.com/simiancraft/google-mcp-suite/issues/38)): Drive's
REST surface takes file data as request media, which the JSON-only MCP wire
cannot carry, so the caller passes `path` and the server reads the bytes.

- **The path** is absolute, as this server process sees it. A client on
  another machine needs its own way to put the file on that filesystem. The
  path goes through the shared guard (`permittedFilePath()`,
  [src/auth's README](../auth/README.md#file-paths)): the suite's credentials
  are always refused, and with `GOOGLE_MCP_FILES_DIR` set the path must
  resolve inside that directory. The server opens only the resolved path, and
  it must be a regular file. All of that is checked before Drive is contacted.
- **The transfer** is a
  [resumable upload](https://developers.google.com/workspace/drive/api/guides/manage-uploads#resumable)
  in 8 MiB chunks, read from disk one at a time. No file data crosses the MCP
  wire, so the 25 MiB inline cap does not apply, and the server holds one
  chunk in memory whatever the file's size. The call returns the new file's
  metadata once Drive reports the upload complete, and lasts as long as the
  transfer.
- **Interruptions.** After every request, the next chunk starts at the byte
  Drive acknowledged, not at the byte sent. When a request is cut off or
  answered 5xx, the server asks Drive how much it holds and continues from
  there. It waits 1, 2, 4, 8, and 16 seconds between consecutive attempts
  that get no new byte acknowledged; the sixth such attempt fails the call.
  Any 4xx from Drive ends the session and fails the call.
- **How long a session can resume.** Only within the call that started it.
  Drive keeps an upload session for one week, but the server neither returns
  nor stores the session URI, so a failed call cannot be continued: the next
  call starts a new upload from the first byte.
- **Failures** report no file. One of them leaves the outcome open: if the
  request carrying the end of the file got no answer, and no later status
  check did either, Drive may have finished the file. The error says so;
  look for the file before uploading again.

The file is stored as uploaded. Conversion to a Google Workspace type stays
with `create_file`.

### Replace a file's content

`update_file_from_path` replaces the content of an existing blob from a local
file. It takes the `fileId`, the `path`, and optionally the `mimeType` of the
new data, and sends the bytes to [`files.update`](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/update)
through the same path guard and the same resumable transfer, with the same
interruption handling. It is the path counterpart of `upload_file_revision`,
whose content travels inline within the 25 MiB cap; over that cap,
`upload_file_revision` refuses and names this method.

- **The target** keeps its ID, name, and location, and gains a new revision.
  The server reads the file's MIME type first and refuses a Google Workspace
  file, as `upload_file_revision` does; nothing is converted.
- **The MIME type.** Give `mimeType` and it is sent as the content type of
  the new data; Drive sets the file's MIME type from it. A type that differs
  from the current one can change it: a `text/plain` file replaced with
  `mimeType: "text/csv"` is a `text/csv` file afterwards, under the same ID.
  Omit `mimeType` and a file of any type other than
  `application/octet-stream` keeps the type it has now. The generic type is
  the exception, in two ways. Given `application/octet-stream` (or
  `binary/octet-stream`) on a file of another type, Drive replaces the
  content and leaves the file's type as it is, so this method cannot set a
  file of another type back to `application/octet-stream`. On a file whose
  type is `application/octet-stream`, with `mimeType` omitted or given as
  the generic type, Drive sets a type it detects from the new bytes when it
  recognizes them: in the calls tried, PNG, PDF, GIF, and HTML content
  changed the file's type, while an empty ZIP archive, JSON, CSV, plain
  text, and random bytes left it `application/octet-stream`. The `mimeType`
  in the result is the type the file has after the call, in either case, so
  read the outcome there. Google Workspace types are refused, in any letter
  case. Every other metadata change stays with `update_file`.
- **The order of checks.** The MIME type read comes first, then the path
  checks, then the upload session. A refused path costs that one read; no
  session starts and no byte is sent, so Drive is never asked to change
  anything.
- **Failures** return no file. The open outcome is the same as on a create:
  if the request carrying the end of the file got no answer, and no later
  status check did either, Drive may have replaced the content. The error
  reports that the end of the file was sent; check the file's revisions
  (`list_revisions`) before uploading again.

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

## Download to a local path

`download_file` and `get_operation` are Drive's long-running download
([`files.download`](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/download)
and [`operations.get`](https://developers.google.com/workspace/drive/api/reference/rest/v3/operations/get),
described in Google's [long-running operations guide](https://developers.google.com/workspace/drive/api/guides/long-running-operations)).
Drive prepares the content in the background and answers with an operation
to follow. Google documents it as the only way to download Google Vids
video; it also takes blobs, with no size cap from this server, and Google
Workspace documents, including earlier revisions of Docs and Sheets. The
`savePath` input and the receipt are the suite extension `export_file` uses
([#38](https://github.com/simiancraft/google-mcp-suite/issues/38)): REST
answers a finished operation with a download URI, and the server fetches that
URI itself and writes the bytes to `savePath`.

- **Start** with `download_file`: `fileId` and `savePath`, plus `mimeType`
  (Google Workspace documents only; without it Drive chooses a default, MP4
  for Vids) or `revisionId` (blobs, Docs, and Sheets).
- **The result** of both methods is the operation: `name`, `done`, and, once
  done, either `error` (`code` and `message`) or `file`, the receipt
  `export_file` returns: `path`, `mimeType` (the type Drive served the content
  as), and `size`. No content and no download URI is returned.
- **Follow** an operation whose `done` is false with `get_operation`, passing
  its `name` and a `savePath`, until `done` is true. Google suggests
  exponential backoff between reads, such as 10 seconds. Nothing is written
  while an operation is in progress. Drive can also answer `download_file`
  with an operation that is already done; the server saves the content in
  that same call, and there is nothing to follow.
- **Failures.** An operation that failed is a result, not an error: `done` is
  true, `error` says why, and no file is written. A finished operation whose
  content cannot be fetched, or whose transfer is interrupted, is an error
  that names the operation; `savePath` is left as it was, and `get_operation`
  with that name tries the save again. The error does not include the
  download URI; a failed connection is reported with its error code (such as
  `ECONNRESET`) at most.
- **How long an operation lasts.** The `files.download` page says operations
  are valid for 24 hours from creation; the guide says at least 12 hours.
  Only the account that started an operation can read it, and the guide warns
  that Drive may answer 403 for one that has already completed. In either
  case, start again with `download_file`.
- **The path** follows the rules above for `export_file`, checked before
  Drive is contacted, and the content is completed the same way: written to
  a `.google-mcp-<uuid>.part` file beside the destination and renamed over
  `savePath` once it has all arrived. The suite's 25 MiB inline cap does not
  apply, because the bytes stream to disk.

`read_file_content` and `download_file_content` keep their 25 MiB cap, and
their refusal of a larger blob names `download_file`.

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
