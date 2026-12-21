# Google Chat coverage

## Partial mappings

Each tool below keeps its published name, schemas, and hints, but at least one
published case has no guaranteed equivalent in the Chat REST API. The
supported paths are implemented; everything else is refused or reported, not
approximated. Each operation's `index.ts` cites its page.

### Read state

Both tools address only the calling account (`users/me`) and write only
`lastReadTime`, with `updateMask=last_read_time`.

`mark_as_read` ⚠️ maps to `users.spaces.updateSpaceReadState` for a
conversation, and to `spaces.messages.list` then
`users.spaces.threads.updateThreadReadState` for a thread.

- A conversation is marked read through its newest top-level message only.
  Thread replies have their own read state and stay as they were; pass
  `threadIds` for them.
- A thread is marked read at the `createTime` of its newest listed message,
  never at the wall clock. When Google lists no message for the thread, or
  the listing is refused, that thread fails with no write and is reported in
  `failedThreadReadStates`.
- The newest message is listed before the write, so a message that arrives
  between the two requests stays unread.
- Items are processed one at a time and the call is not atomic. A failure is
  recorded under the item's zero-based index and does not undo the items
  already written.

`mark_as_unread` ⚠️ maps to `users.spaces.getSpaceReadState` then
`users.spaces.updateSpaceReadState`, or to
`users.spaces.threads.getThreadReadState` then
`users.spaces.threads.updateThreadReadState`.

- The comparison with the current read state runs locally, between two
  separate requests. Google documents no atomic compare-and-set, so a read
  state that changes between the read and the write is overwritten.
- `lastReadTime` is written only when it is earlier than the current read
  state. An equal or later time succeeds without a write.
- Google documents no default for a read state without a `lastReadTime`. That
  case is refused after the read, with no write.
- `lastReadTime` must be an RFC 3339 timestamp from `0001-01-01T00:00:00Z`
  through `9999-12-31T23:59:59.999999999Z` once its offset is applied; year
  0000 is refused as written. For a thread it must also be at or after
  `1970-01-01T00:00:00Z`. Both are refused before any request.

### Conversation creation

`create_conversation` maps to `spaces.setup`, preceded by
`spaces.findDirectMessage` or `spaces.findGroupChats` where an existing
conversation can be reused, and followed by `spaces.patch` when `historyOn`
is given for a named space or group chat the call created.

- The options are checked by presence before any request. A `displayName`
  that is given must hold 1 to 128 characters. Without one, a `description`
  or `externalUserAllowed` of any value is refused, the empty string and
  `false` included.
- Chat has no method that names the caller, so each call with valid options
  first reads the account's address from Gmail's `users.getProfile`, through
  the same credentials. When that read fails, nothing is looked up or set up.
- The account's own address is taken out of `members` before they are
  counted, so the account and one other person make a direct message. Members
  that name only the account are refused. The limit of 20 counts the people
  who remain.
- One comparison decides both whether a member is the account and whether
  two members are one person; it runs before the kind of conversation is
  chosen and before any request is built. Case never sets two addresses
  apart. For a `gmail.com` or `googlemail.com` address the dots in the
  username do not either, and the two domains are taken as one, so
  `first.last@gmail.com`, `firstlast@gmail.com`, and
  `firstlast@googlemail.com` are one person. On every other domain, a
  Workspace organization's included, dots are kept and tell two people apart.
  A `+tag` suffix is not folded. The comparison is never sent: a person named
  in several spellings is sent once, in the first spelling given, lowercased.
- A consumer account is recognized by a `gmail.com` or `googlemail.com`
  address. For one, `externalUserAllowed` is never sent, even when true:
  Google asks for it to be omitted, and such a space admits any Chat user. An
  unmanaged account on any other domain is treated as a Workspace account.
  For a Workspace account the field is sent only when true, and Google can
  leave external members out of the conversation without an error.
- A named space is never looked up first. Each call sets up a new one, so a
  repeated call creates a duplicate or fails with `ALREADY_EXISTS`.
- A direct message is set up directly, and `spaces.setup` returns an existing
  one. Only a call with `historyOn` looks it up first, with
  `spaces.findDirectMessage`.
- A group chat is always looked up first, with `spaces.findGroupChats` in
  the expanded view. A chat is reused only when its count of joined people is
  the caller plus every member asked for; Google can answer with chats that
  leave out people the caller blocks or is blocked by, and those are passed
  over. A chat returned without a count is refused, and nothing is created.
  When several chats match, the first one Google returns is reused.
- An existing direct message or group chat is never changed. With `historyOn`
  it is returned only when it reports that same history state; any other
  state, or none, fails with `FAILED_PRECONDITION`.
- The history of a direct message is never written. `spaces.setup` does not
  say whether a direct message is new, and one can appear between the lookup
  and the setup, so a direct message is never known to be new. With
  `historyOn`, the one `spaces.setup` returns is held to the same rule as an
  existing one: returned when it reports the requested state, and otherwise
  failed with `FAILED_PRECONDITION`, unchanged. A new direct message whose
  default state differs from the request therefore exists after the failure;
  the error names it.
- For a named space or group chat the call set up, `historyOn` is written
  with `updateMask=space_history_state` and no other field. When that write
  fails, for example because domain policy fixes history, the conversation
  already exists and the error names it; the call is not repeated.
- The confirmations the tool's page requires, for `externalUserAllowed` true
  and for either `historyOn` value, are stated in the input descriptions for
  the calling agent to carry out. The server cannot ask the user itself.

⚠️ = destructive (`destructiveHint`), transcribed from each tool's page.

See [#416](https://github.com/simiancraft/google-mcp-suite/issues/416).

## Attachment media (suite extension, #358)

`upload_media` is [`media.upload`](https://developers.google.com/workspace/chat/api/reference/rest/v1/media/upload)
and `download_media` is [`media.download`](https://developers.google.com/workspace/chat/api/reference/rest/v1/media/download).
REST carries the attachment's bytes as request media and as the response
body. The MCP wire is JSON only, so both methods take the bytes two ways:
base64 in the JSON itself, or a file on the server's disk that the caller
names by absolute path, as the server process sees it. The path inputs
(`path` and `savePath`) are a suite extension. They follow Gmail's
`AttachmentFile` and `download_attachment`, and Drive's
[local file paths](../drive/COVERAGE.md#local-file-paths-suite-extension-38),
and use the same guard, `permittedFilePath()`: a path that reaches the
suite's credentials is refused under any name, and with
`GOOGLE_MCP_FILES_DIR` set the path must resolve inside that directory. The
server reads or writes only the resolved path, and checks it before Chat is
contacted.

### Size limits

| Transport | Limit | Where it comes from |
|-----------|-------|---------------------|
| base64 in JSON (`base64Content`, `data`) | 26214400 bytes (25 MiB), decoded | the suite's shared `MAX_DOWNLOAD_BYTES`, the ceiling for bytes that buffer whole into a JSON string |
| a file on the server (`path`, `savePath`) | 209715200 bytes (200 MiB) | Chat's own limit for one attachment: `mediaUpload.maxSize` of `media.upload` in the [discovery document](https://chat.googleapis.com/$discovery/rest?version=v1) |

Google publishes no size limit for `media.download`. The saved download is
bounded by the upload limit, on the reasoning that Chat stores no attachment
larger than it accepts.

### `upload_media`

- **Inputs.** REST's `parent` (`spaces/{space}`) and the request body's
  `filename`, plus `mimeType` and exactly one of `base64Content` or `path`.
  `mimeType` is sent as the content type of the media part, and
  `application/octet-stream` is sent when it is omitted.
- **Output.** `attachmentDataRef`, with `resourceName` and
  `attachmentUploadToken` as Chat returns them.
- **Transfer.** One multipart request. A `path` must name a regular file, and
  the open does not wait for a FIFO's writer. Its size is checked against the
  limit before it is read, and the read is bounded as well: it asks for no
  more than one byte past the limit, so a file that grows over the limit
  after the size check is refused there, before Chat is contacted. A file
  that grows and stays within the limit is uploaded as it was read. The file
  is read whole into memory, so one call holds at most the limit plus that
  one byte. Nothing is written, so there is nothing to clean up.
  `media.upload` also offers a resumable protocol, which is not used.
- **Annotations.** An additive write that is not idempotent: each call
  uploads again and returns a different reference. Uploading alone posts
  nothing to the space, so it is closed-world.

### `download_media`

- **Inputs.** REST's `resourceName`, plus `savePath`. `alt=media` is always
  sent; REST serves the bytes only on that form.
- **Output.** `resourceName` and the `size` in bytes, with `data` (standard
  base64) or, when `savePath` was given, the resolved `path` in its place.
- **Transfer.** Chat's Attachment resource carries no size, so the response
  is read as a stream and counted as it arrives. The transfer stops
  at the first chunk that passes the limit, and the server holds at most one
  chunk beyond it. With `savePath` the bytes go to disk as they arrive and
  are never buffered whole.
- **Completion.** A directory at `savePath` is refused before Chat is
  contacted, and nothing on disk is touched until Chat has answered. The
  bytes go to a new file in the destination's directory
  (`.google-mcp-<uuid>.part`), which is renamed over `savePath` when the
  stream ends. Until then `savePath` holds what it held before, and a file
  already there is replaced only by the whole media. A transfer that fails
  or passes the limit removes the new file and returns an error. A process
  killed mid-transfer can leave the `.part` file behind.
- **Annotations.** A read under the rubric, as Gmail's `download_attachment`
  is: it changes nothing in Chat, and repeating it replaces the same local
  file.

### What the two methods do not reach yet

`download_media` takes an attachment's `attachmentDataRef.resourceName`, and
a message is created with the `attachmentUploadToken` that `upload_media`
returns. No shipped operation projects the first or accepts the second:
`list_messages` and `search_messages` keep the hosted toolset's attachment
shape, whose `attachmentId` is the attachment's resource name, and
`send_message` takes no attachment. Both arrive with the REST message methods
planned under [#152](https://github.com/simiancraft/google-mcp-suite/issues/152).

[`spaces.messages.attachments.get`](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.messages.attachments/get)
is not offered: it accepts only app authentication (`chat.bot`), which the
suite's user OAuth cannot supply. A Drive file attachment is referenced by
`driveDataRef`, which Google documents for use with the Drive API.
