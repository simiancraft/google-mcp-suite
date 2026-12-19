# Drive tool coverage

Tracks what this server exposes against Google's surface, so gaps are visible.

This server exposes 56<!-- count:drive.operations --> operations across 13<!-- count:drive.tools --> Drive MCP tools and 43<!-- count:drive.methods --> REST methods.

- MCP toolset reference: `https://developers.google.com/workspace/drive/api/reference/mcp`
- REST reference: `https://developers.google.com/workspace/drive/api/reference/rest`
- Discovery: `https://www.googleapis.com/discovery/v1/apis/drive/v3/rest`

## Tools: the MCP toolset (`tools/`, 13<!-- count:drive.tools --> of 18)

| Tool | REST under it |
|------|---------------|
| `search_files` | `files.list` (query translated, see below) |
| `list_recent_files` | `files.list` (`recency`/`lastModified`/`lastModifiedByMe` orderings) |
| `get_file_metadata` | `files.get` |
| `get_file_permissions` | `permissions.list` (every page walked; the contract has no page token) |
| `read_file_content` | `files.export` / `files.get alt=media`, optional `comments.list` |
| `download_file_content` | `files.export` / `files.get alt=media` (latest), `revisions.get alt=media` (selected blob), base64 |
| `create_file` | `files.create` (multipart media) |
| `copy_file` | `files.copy` |
| `share_file` | `permissions.list`, `permissions.create`, `permissions.update`, and `files.get` for the link |
| `upload_file_revision` | `files.get` (blob check), `files.update` (media), and `revisions.get` (returned head ID) |
| `list_file_revisions` | `files.get` (download capability, head ID, and any ETag) and `revisions.list` (all pages) |
| `add_comment_reply` | `replies.create` with `replyContent` as `content`, returning a Post |
| `resolve_comment_thread` | `replies.create` with only a `resolve` or `reopen` action, returning an empty object |

The MCP pages mark `create_file`, `copy_file`, `share_file`,
`upload_file_revision`, `add_comment_reply`, and `resolve_comment_thread` as
open-world. Revision uploads are also destructive and non-idempotent.

### Divergences from the hosted toolset, by necessity

The hosted toolset runs on Google's internal backends; this server reproduces
its contracts through REST v3, which cannot do everything those backends do:

- **`share_file` refuses Chat spaces.** The [GA tool](https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/share_file)
  accepts `chatSpaceId`, but Drive REST v3 [Permission](https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions)
  has no Chat space grantee. New email grants request notification and use
  `group` for `@googlegroups.com` and `user` otherwise. Custom-domain groups
  cannot be distinguished from users by address alone. New public link grants
  use `anyone` with discovery disabled.
- **[`request_access`](https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/request_access) is omitted.**
  The caller requests a role on a file and can include a message for the owner.
  Drive v3 [`accessproposals`](https://developers.google.com/workspace/drive/api/reference/rest/v3/accessproposals)
  exposes only `get`, `list`, and `resolve` for existing proposals. The
  [v3 discovery document](https://www.googleapis.com/discovery/v1/apis/drive/v3/rest)
  lists no method to submit a new request. [`permissions.create`](https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions/create)
  grants access directly.
- **`get_file_permissions` omits `chatSpaceId`.** The [MCP Permission](https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/get_file_permissions#Permission)
  includes this optional string, but the [REST v3 Permission](https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions)
  exposes no Chat space resource name. The output schema accepts it, and the
  field mask requests the other eight fields. The tool returns `pendingOwner`
  only when true and an empty `permissions` array when there are no grants.
- **[Search](https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/search_files).**
  The optional string `query` defaults to non-trashed files. We add
  `trashed = false` unless the caller supplies a trash predicate. The tokenizer
  preserves quoted values and maps `title`, `parentId`, and `owner` to `name`,
  membership in `parents`, and membership in `owners`. Other terms pass through
  to [REST search](https://developers.google.com/workspace/drive/api/guides/ref-search-terms).
  REST may reject hosted predicates such as `ancestors`, `creator`, `sharedFrom`,
  `sharedTo`, `folderProperties`, `followUp`, and the `anyone`, `domain`, or
  `external` visibility values. Filtering one page locally would miss matches.
  Optional `orderBy` accepts one `modifiedTime` or `viewedByMeTime` clause,
  descending by default. Empty or absent uses [REST ordering](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/list)
  because REST has no relevance key to guarantee hosted ranking.
- **[Recent files](https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/list_recent_files).**
  Missing or unrecognized `orderBy` strings use recency. The page size defaults
  to 10. Both lists take optional integer `pageSize` and string `pageToken`,
  return a `files` array (empty when absent), and forward `nextPageToken` when present.
- **[File metadata](https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/get_file_metadata)**
  requires a string `fileId` and returns the same File used in both lists.
  Only metadata and search take the optional boolean `includeRichMetadata`.
  When true, the mask adds the owner display name and last editor name and
  email. See the shared File table below for unavailable `visibility`,
  `lastCommentedTime`, and metadata-only `publishMetadata`.
- All three accept optional booleans `includeExternalityState` and
  `excludeContentSnippets` and the five-value `snippetVerbosity` enum.
  Explicit verbosity conflicts with snippet exclusion. REST supplies neither
  snippets nor externality classification, so those outputs remain absent.
- **`read_file_content` uses REST text exports.** Docs and Slides export as
  plain text and Sheets as CSV (first sheet only). Text-like blobs (text,
  JSON, XML, and SVG) download as UTF-8, including structured types outside
  the hosted MIME list because they already contain text. REST has no direct
  text export for PDF, Office, OpenDocument, images, or video transcripts.
  Unsupported types return empty `fileContent` and `textFormattingNotSupported: true`.
  Use `download_file_content` for bytes. File metadata supplies `title`,
  `viewUrl`, and `sharedDriveId` from `name`, `webViewLink`, and `driveId` when available.
- **Comment positions are unavailable in exports.** With `includeComments`,
  Docs, Sheets, and Slides return `commentThreads` from all pages of
  `comments.list`. REST anchors do not map to plain text or CSV offsets,
  so `[comment:ID]` references follow the text in thread order. Each ID
  matches a thread's `commentId` and initial `postId`. The head post uses
  the REST comment's `modifiedTime`, which can include reply activity.
  A missing or false `resolved` flag means `OPEN`. Resolve and reopen actions
  remain in `replies` even when they carry no text.
  Other types return `commentsNotSupported: true` only when requested.
- **Blob transfers are capped.** `read_file_content`, `download_file_content`,
  and `upload_file_revision` refuse transfers over 25 MiB decoded. The two
  reads refuse with an error naming `download_file`, the method that saves a
  larger file to a local path; the upload refuses with an error naming
  `update_file_from_path`, the method that replaces content from one.
- **Revision downloads.** [GA download_file_content](https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/download_file_content)
  takes required `fileId` and optional `exportMimeType` and `revisionId`, all strings.
  It returns string `id` and base64 `content`, with `title` and `mimeType` strings
  when Drive supplies them. The title is the current file name. Omitting
  `revisionId` selects the latest content. Drive [requires Keep Forever](https://developers.google.com/workspace/drive/api/guides/manage-revisions)
  for blob revision downloads. This read never changes retention. For native
  files, `files.export` has no revision selector. Drive documents
  [browser export links and long-running downloads](https://developers.google.com/workspace/drive/api/guides/manage-downloads)
  for earlier versions. Neither satisfies the inline bytes contract: a browser
  link is not content, and a long-running download writes to a local path
  (`download_file` takes a `revisionId` for Docs and Sheets). The tool rejects
  native revision requests instead of exporting the latest version.
- **`list_file_revisions`** follows every page token internally. The separate
  `list_revisions` method returns one page per call. [REST](https://developers.google.com/workspace/drive/api/reference/rest/v3/revisions/list)
  can omit older history. The tool uses the file download capability and treats
  [unpinned earlier blob revisions](https://developers.google.com/workspace/drive/api/guides/manage-revisions)
  as unavailable for download. It omits `fileEtag` when the file response lacks an ETag.
- **Revision uploads target blobs only.** Drive REST v3 returns no ETag and
  ignores `If-Match` on media uploads. The tool refuses requests that supply
  `etag` before contacting Drive and never populates `fileEtag`.
  Drive only supports revision publishing for
  editor files, so blob revisions omit `publishMetadata`.
- **`create_file`'s deprecated parameters** (`mimeType`, `content`,
  superseded on the page itself by `contentMimeType` and
  `textContent`/`base64Content`) are not transcribed.

## Methods: REST reference (`methods/`, 43<!-- count:drive.methods -->)

| Resource | Implemented |
|----------|-------------|
| files | `create_file_from_path`, `copy_file_with_comments`, `update_file`, `update_file_from_path` ⚠️, `trash_file` ⚠️, `untrash_file`, `delete_file` ⚠️, `empty_trash` ⚠️, `export_file`, `download_file`, `watch_file` ⚠️ |
| permissions | `list_permissions`, `get_permission`, `create_permission` ⚠️, `update_permission` ⚠️, `delete_permission` ⚠️ |
| comments | `list_comments`, `get_comment`, `create_comment`, `update_comment`, `delete_comment` ⚠️ |
| replies | `list_replies`, `get_reply`, `create_reply`, `update_reply`, `delete_reply` ⚠️ |
| revisions | `list_revisions`, `get_revision`, `update_revision`, `delete_revision` ⚠️ |
| drives | `list_shared_drives`, `get_shared_drive`, `create_shared_drive`, `update_shared_drive`, `delete_shared_drive` ⚠️, `hide_shared_drive`, `unhide_shared_drive` |
| changes | `get_start_page_token`, `list_changes`, `watch_changes` ⚠️ |
| channels | `stop_channel` ⚠️ |
| operations | `get_operation` |
| about | `get_about` |

⚠️ = destructive (`destructiveHint`), per the annotation rubric in
EXTENDING.md: `trash_file` is a reversible removal (reversible removals still
count, Gmail's `trash_message` precedent), while `delete_file`,
`empty_trash`, `delete_revision`, and `delete_shared_drive` are permanent.
`hide_shared_drive`/`unhide_shared_drive` toggle a view flag and are
classified as updates (Calendar's `hidden` precedent). `stop_channel` is a
removal: it ends a channel's delivery. `watch_changes` and `watch_file` remove
nothing and are destructive as standing side effects (the `create_filter` and
Calendar `watch_events` precedents): a channel keeps reporting activity to an
address until it expires or is stopped. Both are also open-world, because
Google delivers to an external HTTPS address the caller names, and
non-idempotent on the creates precedent: each call opens a channel.

### Sharing permissions

Both `get_file_permissions` and `list_permissions` return grant IDs and
expiration times. The tool walks every page and reports `pendingOwner` only
when true. The REST method returns one page at a time, preserves explicit
false values, and includes inheritance details. Use `get_permission` to
inspect a single grant by ID.

`share_file` grants access by email or returns a public link for
`permissionId: "anyoneWithLink"`. It preserves stronger roles and can update
expiration for email grants. Use `update_permission` to lower a role and
`delete_permission` to revoke access.

Following the Calendar ACL precedent, `create_permission` and
`update_permission` are destructive and open-world. Either operation can
expose data to others or transfer ownership. Neither is retried automatically
after credential refresh because a notification or ownership change can have
external effects. Revocation with `delete_permission` is an idempotent removal.

For live verification, grant a controlled test user reader access to a fresh
test file with `sendNotificationEmail: false`, list and get the grant, update
it to commenter, revoke it, confirm its absence, and remove the test file.
Keep public access, email delivery, and ownership transfer out of this pass.

### Local file paths (suite extension, #38)

`create_file_from_path` is [`files.create`](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/create)
with media sent by [resumable upload](https://developers.google.com/workspace/drive/api/guides/manage-uploads#resumable).
REST takes the file data as request media. The MCP wire is JSON only, so the
`path` input is a suite extension: an absolute path, as the server process
sees it, that the server reads. It follows Gmail's `AttachmentFile` and uses
the same guard, `permittedFilePath()`: a path that reaches the suite's
credentials is refused under any name, and with `GOOGLE_MCP_FILES_DIR` set
the path must resolve inside that directory. The server opens only the
resolved path, requires a regular file, and checks all of it before
contacting Drive.

- **Inputs.** `path`, plus REST's `name` (default: the basename of `path`),
  `parents` (one folder), `description`, and `mimeType`. `mimeType` is sent as
  the upload's content type, never as the file resource's type, and Google
  Workspace types are rejected, so nothing is converted. Other writable File
  fields, a pregenerated `id`, and the query parameters `keepRevisionForever`,
  `ocrLanguage`, `useContentAsIndexableText`, and `ignoreDefaultVisibility`
  are not exposed.
- **Transfer.** 8 MiB chunks (a multiple of the 256 KiB Drive requires), read
  from disk one at a time. The 25 MiB cap on inline content does not apply.
  The output is the same File projection the other file methods return, and
  only a completed upload returns one.
- **Recovery.** Each chunk starts at the byte Drive acknowledged in the
  previous response's `Range` header. After an interrupted request or a 5xx,
  the server sends the status request (`Content-Range: bytes */<size>`) and
  continues from the byte Drive reports. Six consecutive attempts without a
  newly acknowledged byte fail the call, with waits of 1, 2, 4, 8, and 16
  seconds between them. Any 4xx ends the session, as the guide directs, and
  fails the call; Drive answers 404 for an expired session.
- **How long a session can resume.** Within the call only. Drive keeps a
  session for one week, but the session URI is neither returned nor stored,
  so a later call starts a new session from the first byte.
- **Annotations.** A create under the rubric: additive, not idempotent, and
  closed-world, so the server never replays it after a credential refresh.

`update_file_from_path` is [`files.update`](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/update)
with media, sent through the same guard and the same resumable transfer
(`PATCH` on the file's upload URL). It is the path counterpart of the
toolset's `upload_file_revision`.

- **Inputs.** REST's `fileId`, plus `path` and `mimeType`. `mimeType` is sent
  as the upload's content type, and Drive sets the file's MIME type from it.
  A given type that differs can change it (observed live: `text/plain`
  became `text/csv` on the same file ID, with no conversion). When it is
  omitted the handler sends the type the file has now, so a file of any type
  other than `application/octet-stream` keeps its type (observed live in
  eight calls of eight, PNG bytes among them).
  Drive does not apply `application/octet-stream` (observed live: given on a
  file of another type in six calls, it replaced the content and wrote a new
  revision each time, and the file kept its type, whether `text/plain`,
  `application/pdf`, `image/png`, `text/csv`, or
  `application/vnd.google-earth.kml+xml`; `binary/octet-stream` did the same
  in the one call tried). So this method cannot set a file of another type
  back to `application/octet-stream`. Ten other given types were stored as
  the file's type; no type beyond those twelve was tried, and why Drive
  leaves the type alone is not known.
  A file whose type is `application/octet-stream` does not reliably keep it.
  Omitted and given `application/octet-stream` are the same request there,
  since the handler sends the current type, and Drive set a type matching
  the new bytes when it recognized them (observed live, each call on a fresh
  `application/octet-stream` blob titled `.bin`: with `mimeType` omitted, PNG
  bytes made the file `image/png` in three calls of three, PDF bytes
  `application/pdf`, GIF bytes `image/gif`, and HTML text `text/html`, while
  an empty ZIP archive, JSON text, CSV text, plain text, and 1024 random
  bytes left it `application/octet-stream`; given `application/octet-stream`,
  PNG and PDF bytes changed the type the same way and plain text did not;
  given `binary/octet-stream`, PNG bytes made it `image/png`). Nine kinds of
  content were tried and four were detected; which other bytes Drive
  recognizes is not known, and an empty ZIP archive may not stand for one
  with entries. The title did not decide the type in the one case tried: an
  `application/octet-stream` file renamed `.csv` and given CSV bytes stayed
  `application/octet-stream`. Google's `files` reference says of `mimeType`
  that Drive "attempts to automatically detect an appropriate value from
  uploaded content, if no value is provided"; that `application/octet-stream`
  counts as no value is an inference from these calls, not something the
  page says. Naming the type in the session's file resource changed neither
  outcome (observed live in four calls, with requests this handler does not
  make: with the resource `{"mimeType":"application/octet-stream"}`, PNG
  bytes still made an `application/octet-stream` file `image/png`, and a
  `text/csv` file stayed `text/csv`).
  The File in the answer carries the type the file has afterwards, in every
  call observed, including those where the type changed, so a caller reads
  the outcome there.
  Google Workspace types are rejected, in any letter case. The session
  request carries an empty file resource, so no other metadata changes:
  those stay with `update_file`, which does not take a MIME type.
  The query parameters `keepRevisionForever`, `ocrLanguage`, and
  `useContentAsIndexableText` are not exposed.
- **Target.** Blobs only. The handler reads the file's `mimeType` first and
  refuses a Google Workspace file, or one with no MIME type, as
  `upload_file_revision` does. That read precedes the path checks, so a
  refused path costs one read; no session starts and no byte is sent.
- **Output.** The File projection the other file methods return, from the
  response that completes the upload.
- **Annotations.** Destructive, not idempotent, and closed-world. The
  rubric's update line (non-destructive, idempotent) rests on field
  overwrites. This method overwrites a blob's bytes and writes a new revision
  on every call, the replacement Google's `upload_file_revision` page
  publishes as destructive and not idempotent, so it carries those two hints.
  Not idempotent also means the server never replays the transfer after a
  credential refresh. Closed-world is the rubric's default; the tool's
  open-world hint is its own page's.

### Changes feed

The feed is read by pull and the caller holds every checkpoint. The server
stores no page token, runs no poller, and hosts no notification receiver (#40);
[Watch channels](#watch-channels) covers the notifications that say when to
read.
[`get_start_page_token`](https://developers.google.com/workspace/drive/api/reference/rest/v3/changes/getStartPageToken)
returns the token for the present moment. [`list_changes`](https://developers.google.com/workspace/drive/api/reference/rest/v3/changes/list)
requires a `pageToken` and returns one page of changes after it, oldest first.
A page carries either `nextPageToken` (more pages remain) or
`newStartPageToken` (the end of the list). Save the new checkpoint only after
consuming the final page. Google documents that these page tokens do not
expire.

Each [Change](https://developers.google.com/workspace/drive/api/reference/rest/v3/changes)
projects `removed`, `fileId`, `time`, `driveId`, and `changeType`, plus `file`
in the shared File shape (the method mask) or `drive` as a SharedDrive. A
removal (deletion or loss of access) is an entry with `removed: true` and no
`file` or `drive`. Drive includes removals unless `includeRemoved` is false.
An unknown `changeType` is dropped. The deprecated `type`, `teamDriveId`, and
`teamDrive` fields are not projected.

Both methods accept `driveId` for one shared drive's feed. Three
`changes.list` parameters are not exposed: `spaces` (its only other value,
`appDataFolder`, needs the `drive.appdata` scope, which the suite does not
request), and `includePermissionsForView` and `includeLabels` (the File
projection carries neither permissions nor label info).

### Watch channels

A watch channel makes Google send an HTTPS POST to an address whenever a
watched resource changes ([push notifications guide](https://developers.google.com/workspace/drive/api/guides/push)).
The suite opens and stops channels. It neither receives nor relays a
notification: the caller supplies the address and operates the receiver
behind it, on the ruling in issue #40 (the suite does not host a receiver,
and the caller keeps its own page tokens).

[`watch_changes`](https://developers.google.com/workspace/drive/api/reference/rest/v3/changes/watch)
opens a channel on the changes feed of the user or, with `driveId`, a shared
drive. Google requires a `pageToken`; pass one the caller already holds (from
`get_start_page_token` or a saved `newStartPageToken`). [`watch_file`](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/watch)
opens a channel on one file by `fileId`. The channel fields are the shared
`ChannelInput` entity, sent as the request body apart from the resource
parameters; the result is the shared `Channel` entity. [`stop_channel`](https://developers.google.com/workspace/drive/api/reference/rest/v3/channels/stop)
ends any channel, whichever method opened it.

What the caller does around those three operations:

- **Operate the receiver.** `address` must be a public HTTPS URL with a valid
  certificate (not self-signed, not revoked, issued by a trusted authority,
  and matching the hostname). The input rejects anything that is not an
  `https://` URL before a request is sent; Google decides the rest. The
  receiver answers 200, 201, 202, 204, or 102 to acknowledge a notification.
- **Correlate each POST.** Choose a unique `channelId` (64 characters at most)
  and, optionally, a `token` (256 at most). Google echoes them in the
  `X-Goog-Channel-ID` and `X-Goog-Channel-Token` headers of every POST; check
  both to verify and route it. Do not put secrets in the token.
- **Read the changes.** A notification has no body and does not say what
  changed. The first one (`X-Goog-Resource-State: sync`) only announces the
  channel. On a feed channel, later ones mean the feed gained entries (the
  guide's table names the state `change`; its example shows `changed`): read
  them with `list_changes`. On a file channel the state is `add`, `remove`,
  `update`, `trash`, or `untrash`, and an `update` may carry `X-Goog-Changed`
  (`content`, `properties`, `parents`, `children`, `permissions`); read the
  file with `get_file_metadata`. The guide says more states may be added, so
  ignore any the receiver does not recognize.
- **Keep your own checkpoints.** The page tokens from `list_changes` are the
  caller's to store between notifications; the suite stores nothing. Treat a
  notification as a prompt to read, and the saved token as the source of
  truth.
- **Renew before expiry.** A channel ends at the returned `expiration` (Unix
  milliseconds) and is never renewed automatically. `expiration` on the
  request asks for an end time; without it the channel lasts 3600 seconds
  (one hour), and the maximum is 86400 seconds (one day) ahead for
  `watch_file` and 604800 seconds (one week) for `watch_changes`. Open a
  replacement with a new `channelId` before the old one expires, and expect
  an overlap in which both deliver.
- **Stop with the returned IDs.** Keep `id` and `resourceId` from the watch
  result and pass them to `stop_channel` as `channelId` and `resourceId`. Only
  the same account, through the same OAuth client, that opened a channel can
  stop it. Google answers with an empty body, so the result confirms the two
  IDs sent.

Deliberate choices in the shapes:

- The delivery `type` is not an input; the handlers send `web_hook`, the value
  the push guide documents.
- The lifetime is the Channel body's `expiration`, the field the Drive guide
  documents. Calendar's `watch_events` takes `ttl` instead because its
  reference page documents `params.ttl`; Drive's pages do not. The Channel
  body's `payload` and `params` are not exposed.
- `watch_changes` exposes the `changes.watch` parameters that select a feed
  (`pageToken`, `driveId`, `includeRemoved`, `restrictToMyDrive`). `pageSize`
  and `includeCorpusRemovals` shape a page of changes, and this method returns
  a Channel, so they are not exposed; neither are `spaces`,
  `includePermissionsForView`, and `includeLabels`, as on `list_changes`.
- `watch_file` exposes `fileId` only. `acknowledgeAbuse` applies to media
  downloads, and `includePermissionsForView` and `includeLabels` shape a File
  response this method does not return.

For live verification, open both channels with distinct IDs at an HTTPS
endpoint the pass controls, make a disposable change, match each POST to its
channel, stop both with the returned IDs (on failure too), and remove only the
pass's own files.

### Naming notes

- `create_file_from_path` is `files.create`. The toolset's `create_file` owns
  the bare name and carries content inline, so the method is named for what it
  adds, as `copy_file_with_comments` is.
- `update_file_from_path` is `files.update` with media. `update_file` owns
  the bare name for metadata, so the content method is named as
  `create_file_from_path` is.
- `copy_file_with_comments` calls `files.copy` with `copyComments: true` to
  carry over open comments. Google's `copy_file` tool omits this option.
- `get_operation` keeps the bare REST name although it takes a `savePath`:
  `files.download` is the only Drive v3 method that returns an Operation, so
  every operation it reads is a download.

- v3 has no trash method (trashing is `files.update {trashed}`), so the
  `files.update` page is transcribed four times: `update_file`
  (metadata-only, no `trashed` field), `update_file_from_path` (content
  and its MIME type), and the `trash_file`/`untrash_file` pair, which reuses Gmail's trash vocabulary and carries its own
  annotations.
- The REST resource `drives` reads as "the drive" in a wire name
  (`delete_drive` invites misreading as something account-wide), so the
  methods say `*_shared_drive`, Google's own prose noun. Outputs keep REST's
  `drives` key.

Handlers always declare shared-drive support (`supportsAllDrives`,
`includeItemsFromAllDrives` on list); the legacy opt-in flags are not
exposed. `create_shared_drive` defaults REST's required `requestId` to a
random UUID so the operation stays an honest create.

### Local file destinations (suite extension, #38)

`export_file` is [`files.export`](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/export).
REST returns the exported bytes as the response body. The MCP wire is JSON
only, so the `savePath` input and the `SavedFile` output are a suite
extension: the server writes the bytes to an absolute path, as the server
process sees it, and returns a receipt in their place. It follows the
`savePath` of Gmail's `download_attachment` and uses the same guard,
`permittedFilePath()`: a path that reaches the suite's credentials is refused
under any name, and with `GOOGLE_MCP_FILES_DIR` set the path must resolve
inside that directory. A directory is refused too. All of that is checked
before Drive is contacted, and the server writes only the resolved path.

- **Inputs.** REST's `fileId` and `mimeType`, plus `savePath`. Drive decides
  which files and formats it can export; the server makes no metadata call
  first.
- **Output.** `SavedFile`: the resolved `path`, the `mimeType` requested, and
  the `size` in bytes written. No content is returned.
- **Transfer.** The response is streamed to disk, never buffered whole, so the
  25 MiB cap on inline content does not apply. Drive's own limit does: an
  export is at most 10 MB, and Drive refuses a larger one.
- **Completion.** The bytes go to a new file in the destination's directory
  (`.google-mcp-<uuid>.part`), which is renamed over `savePath` when the
  stream ends. Until then `savePath` holds what it held before, and a file
  already there is replaced only by a whole export. A failed transfer
  removes the new file and returns an error, never a receipt. A process
  killed mid-transfer can leave the `.part` file behind.
- **Annotations.** A read under the rubric, as `download_attachment` is: it
  changes nothing in Drive, and repeating it replaces the same local file.

`download_file` is [`files.download`](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/download)
and `get_operation` is [`operations.get`](https://developers.google.com/workspace/drive/api/reference/rest/v3/operations/get):
the [long-running download](https://developers.google.com/workspace/drive/api/guides/long-running-operations).
REST answers both with an [Operation](https://developers.google.com/workspace/drive/api/reference/rest/v3/operations),
and a finished one's `response` names a download URI for the content. The
server fetches that URI and writes the content to `savePath`, under the same
guard and the same completion rule as `export_file`, so both methods take
`savePath` and return the `DownloadOperation` entity: the Operation with the
`SavedFile` receipt in the `response`'s place.

- **Inputs.** `download_file` takes REST's `fileId`, `mimeType`, and
  `revisionId`, plus `savePath`. `get_operation` takes REST's `name`, plus
  `savePath`. Both check `savePath` before contacting Drive.
- **Output.** `name`, `done` (false when Drive omits it, as it does while an
  operation is in progress), `error` (`code` and `message`) for an operation
  that failed, and `file` (`SavedFile`) once the content is written. `file`
  is the suite's; REST's `response` (`downloadUri`, `partialDownloadAllowed`),
  `metadata`, and the error's `details` are not projected. The URI answers
  only to the account's token, which the server holds, and the server sends
  no range request.
- **Lifecycle.** An operation in progress is returned as it stands and
  nothing is written; the caller reads it again with `get_operation`. A
  failed operation is returned with its `error`, and nothing is written.
  A finished operation is saved by whichever call sees it finished,
  `download_file` included: Drive can answer the start with an operation
  that is already done, and its guide warns that reading a completed
  operation again may be refused with 403. The server neither waits nor
  polls; one call makes one Drive request, plus the request for the content.
- **Retrieval.** The request for the content is signed with the account's
  token, so the download URI must be HTTPS at `google.com` or
  `googleapis.com` (or a host under them); any other is refused before a
  request is sent. Those cover the hosts Drive named on 2026-12-19:
  `www.googleapis.com` for a blob, `docs.google.com` for a Sheet, and
  `docs.usercontent.google.com` for Vids. Only a 200 is saved. The receipt's
  `mimeType` is the `Content-Type` of that answer without its parameters, or
  `application/octet-stream` when the answer names none. The content is
  streamed to disk, so the 25 MiB cap on inline content does not apply.
- **Failures.** When the content cannot be fetched or the transfer is
  interrupted, the call returns an error that names the operation, `savePath`
  is as it was, and `get_operation` with that name tries again. The error
  never names the download URI: a connection that fails is reported in the
  server's own words, with the transport's error code (such as `ECONNRESET`)
  and none of its message. A receipt exists only for a file that is complete.
- **Validity.** The `files.download` page says operations are valid for 24
  hours from creation; the guide says at least 12 hours and that the duration
  can differ between file types. Only the account that started an operation
  can read it. The server stores no operation names.
- **Annotations.** Both are reads under the rubric, as `export_file` is.
  `download_file` is a POST that starts an operation, but it changes nothing
  in Drive: the operation is a handle on the read that Drive discards, and
  repeating the call starts another and replaces the same local file.

## The File projection

The [GA File output](https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/get_file_metadata)
is shared by `get_file_metadata`, `search_files`, `list_recent_files`, `copy_file`,
and `create_file`. The original 15 tool fields remain, including deprecated
`canAddChildren`. The tool mask now requests three existing method fields
(`starred`, `trashed`, and `writersCanShare`). The shared schema retains
`folderColorRgb` and `copyRequiresWriterPermission` for method write results.
Only the unchanged method mask requests those two. The projector always emits
`id` (empty if missing). All other File fields are optional.

The 21 additions map to the [REST v3 File](https://developers.google.com/workspace/drive/api/reference/rest/v3/files)
as follows.

| Count | GA fields | Source or limitation |
|---|---|---|
| 1 | `appProperties` | Merge private `appProperties` and public `properties` as name/value entries with `isPublic`. Preserve duplicate names across namespaces. Omit when both maps are absent. |
| 4 | `readOnly`, `readOnlyReason`, `inheritedPermissionsDisabled`, `downloadRestriction` | Use the first content restriction's lock and reason, the folder inheritance flag, and the item download restriction's reader and writer flags. |
| 3 | `sharedDriveId`, `shortcutDetails`, `capabilities` | Map `driveId`, shortcut target ID and MIME type, and the four requester flags. REST supplies no shortcut `targetUrl`. |
| 1 | `etag` | The shared projector receives only the response body. REST v3 has no File etag field. A list header cannot identify individual files, and `version` cannot substitute for a conditional request token. |
| 3 | `ownerName`, `lastModifyingUserName`, `lastModifyingUserEmail` | Map owner and last editor details when supplied. The default mask excludes these opt-in rich metadata fields. |
| 4 | `visibility`, `lastCommentedTime`, `publishMetadata`, `externalityState` | Opt-in hosted results. The file body alone lacks the sharing classification, comment history, and published revision details. |
| 4 | `followUps`, `resourceUri`, `folderProperties`, `projectMetadata` | No equivalent File fields for action items, a resource URI, sync flags, or project sources. The GA page names Chat and Calendar source objects without defining their members, so those objects remain open. |
| 1 | `labels` | REST requires specific label IDs and separate label definitions to resolve display names. The shared request has neither. |

## Deferred (issues)

- **#38 media beyond the toolset's base64 boundary**: nothing remains
  deferred. Resumable creates ship as `create_file_from_path`, content updates
  beyond `upload_file_revision` as `update_file_from_path`, direct
  `files.export` as `export_file`, and the long-running download
  (`files.download` + `operations.get`) as `download_file` and
  `get_operation`.

## Intentionally not exposed

- `teamdrives.*`: deprecated; `drives.*` is the replacement and is shipped.
- [`files.generateIds`](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/generateIds)
  remains external. Both [`create_file`](https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/create_file)
  and [`copy_file`](https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/copy_file)
  accept a caller-supplied Drive ID as `pregeneratedId` for blobs, including
  ordinary uploads with conversion disabled. Creation also accepts IDs for
  folders. Drive checks copy source eligibility, avoiding a separate metadata
  read. Callers can reserve IDs via REST before a retryable write. Without
  a reservation, Drive assigns an ID during the write, so neither tool
  requires a separate allocation operation.
- `files.listLabels` / `files.modifyLabels`: Workspace Labels administration,
  a taxonomy system of its own.
- `files.generateCseToken`: client-side encryption (Workspace CSE deployments
  only).
- `apps.*`: the user's installed Drive apps, an app-integration surface, not
  file work.
- `approvals.*` / `accessproposals.*`: Workspace approval workflows.

## Staged update_file migration (#182, switch in #189)

The [GA update_file](https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/update_file)
definition in `tools/update_file` is unregistered. The public REST method keeps the
same operation name until the joint switch. The replacement is destructive,
non-idempotent, and open-world. Both definitions write to Drive.

| Input today | GA input | Effect |
| --- | --- | --- |
| `fileId`, `description`, `starred`, `folderColorRgb`, `writersCanShare` | Same names | Empty description clears it. Folder color requires `#RRGGBB`. |
| `name` | `title` | Nonempty new name. |
| `addParents`, `removeParents` | `parentId` | One nonempty destination replaces the current parent. No separate removal or comma-separated list. |
| `copyRequiresWriterPermission` | Removed | Use `downloadRestriction.restrictedReader` for reader and commenter restrictions. `restrictedWriter` also covers editors. |
| New | `upsertAppProperties`, `removeAppProperties` | Identify by `name` and `isPublic` (default private). An omitted upsert value creates an empty tag. Removal ignores the value and sends null. |
| New | `readOnly`, `readOnlyReason`, `inheritedPermissionsDisabled` | Lock or unlock content, give a reason when locking, or change folder inheritance. |
| New | `etag` | Forward the exact token in `If-Match`. A stale write fails without an unconditional retry. |

The output remains a flat File. Keep `id`, `title`, `parentId`, `mimeType`,
`fileSize`, `description`, `fileExtension`, `contentSnippet`, `viewUrl`,
`sharedWithMeTime`, `createdTime`, `modifiedTime`, `viewedByMeTime`, `owner`,
`canAddChildren` (deprecated), `starred`, `trashed`, and `writersCanShare`.
Drop `folderColorRgb` and `copyRequiresWriterPermission`. Add `appProperties`,
`readOnly`, `readOnlyReason`, `inheritedPermissionsDisabled`, `downloadRestriction`,
`sharedDriveId`, `shortcutDetails`, `capabilities` (including `canAddChildren`),
and `etag` when returned in the response headers.

The GA schema also allows `followUps`, `labels`, `resourceUri`, `folderProperties`,
`projectMetadata`, `ownerName`, `lastModifyingUserName`, `lastModifyingUserEmail`,
`visibility`, `lastCommentedTime`, `externalityState`, and `publishMetadata`.
The REST update projection omits these optional hosted or separately requested
details, `shortcutDetails.targetUrl`, and the existing `contentSnippet`.
