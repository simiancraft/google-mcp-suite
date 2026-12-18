# Drive tool coverage

Tracks what this server exposes against Google's surface, so gaps are visible.

This server exposes 9 tools from Google's Drive MCP toolset and 27 REST
methods for a total of 36 operations.

- MCP toolset reference: `https://developers.google.com/workspace/drive/api/reference/mcp`
- REST reference: `https://developers.google.com/workspace/drive/api/reference/rest`
- Discovery: `https://www.googleapis.com/discovery/v1/apis/drive/v3/rest`

## Tools: the MCP toolset (`tools/`, 9 shipped)

| Tool | REST under it |
|------|---------------|
| `search_files` | `files.list` (query translated, see below) |
| `list_recent_files` | `files.list` (`recency`/`lastModified`/`lastModifiedByMe` orderings) |
| `get_file_metadata` | `files.get` |
| `get_file_permissions` | `permissions.list` (every page walked; the contract has no page token) |
| `read_file_content` | `files.export` / `files.get alt=media` |
| `download_file_content` | `files.export` / `files.get alt=media`, base64 |
| `create_file` | `files.create` (multipart media) |
| `copy_file` | `files.copy` |
| `share_file` | `permissions.list`, `permissions.create`, `permissions.update`, and `files.get` for the link |

The MCP pages mark `create_file`, `copy_file`, and `share_file` as open-world.

### Divergences from the hosted toolset, by necessity

The hosted toolset runs on Google's internal backends; this server reproduces
its contracts through REST v3, which cannot do everything those backends do:

- **`share_file` refuses Chat spaces.** The [GA tool](https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/share_file)
  accepts `chatSpaceId`, but Drive REST v3 [Permission](https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions)
  has no Chat space grantee. New email grants request notification and use
  `group` for `@googlegroups.com` and `user` otherwise. Custom-domain groups
  cannot be distinguished from users by address alone. Public link grants
  use `anyone` with discovery disabled.
- **The query language is translated.** `search_files` documents `title`,
  `parentId = 'x'`, and `owner = 'me'` terms that v3 spells `name`,
  `'x' in parents`, and `'me' in owners`. `lib/query.ts` tokenizes quoted
  values first and maps the terms; everything else passes through verbatim.
- **`contentSnippet` is never populated.** REST v3 serves no content
  snippets, so the field stays in the `File` entity (schema-faithful to the
  MCP pages) but is always absent, and `excludeContentSnippets` is accepted
  with nothing to exclude; both `.describe()` texts say so.
- **`read_file_content` is narrower.** Docs, Sheets, and Slides export to
  text (`text/plain`, `text/csv`); text-like blobs (text, JSON, XML, SVG)
  download as UTF-8. The hosted toolset's PDF/Office/image text extraction
  has no REST equivalent, so those types are refused with guidance toward
  `download_file_content`.
- **Both content tools are capped.** Blob transfers over 25 MiB decoded
  (the suite's base64-in-JSON ceiling, Gmail's attachment maximum) are
  refused with an error citing #38 rather than degraded; `read_file_content`
  and `download_file_content` enforce the same ceiling.
- **`create_file`'s deprecated parameters** (`mimeType`, `content`,
  superseded on the page itself by `contentMimeType` and
  `textContent`/`base64Content`) are not transcribed.

## Methods: REST reference (`methods/`, 27)

| Resource | Implemented |
|----------|-------------|
| files | `update_file`, `trash_file` ⚠️, `untrash_file`, `delete_file` ⚠️, `empty_trash` ⚠️ |
| comments | `list_comments`, `get_comment`, `create_comment`, `update_comment`, `delete_comment` ⚠️ |
| replies | `list_replies`, `get_reply`, `create_reply`, `update_reply`, `delete_reply` ⚠️ |
| revisions | `list_revisions`, `get_revision`, `update_revision`, `delete_revision` ⚠️ |
| drives | `list_shared_drives`, `get_shared_drive`, `create_shared_drive`, `update_shared_drive`, `delete_shared_drive` ⚠️, `hide_shared_drive`, `unhide_shared_drive` |
| about | `get_about` |

⚠️ = destructive (`destructiveHint`), per the annotation rubric in
EXTENDING.md: `trash_file` is a reversible removal (reversible removals still
count, Gmail's `trash_message` precedent), while `delete_file`,
`empty_trash`, `delete_revision`, and `delete_shared_drive` are permanent.
`hide_shared_drive`/`unhide_shared_drive` toggle a view flag and are
classified as updates (Calendar's `hidden` precedent).

Naming notes, both anti-misreading measures:

- v3 has no trash method (trashing is `files.update {trashed}`), so the
  `files.update` page is transcribed three times: `update_file`
  (metadata-only, no `trashed` field), and the `trash_file`/`untrash_file`
  pair, which reuses Gmail's trash vocabulary and carries its own
  annotations.
- The REST resource `drives` reads as "the drive" in a wire name
  (`delete_drive` invites misreading as something account-wide), so the
  methods say `*_shared_drive`, Google's own prose noun. Outputs keep REST's
  `drives` key.

Handlers always declare shared-drive support (`supportsAllDrives`,
`includeItemsFromAllDrives` on list); the legacy opt-in flags are not
exposed. `create_shared_drive` defaults REST's required `requestId` to a
random UUID so the operation stays an honest create.

## The File projection

One `File` noun serves both wings: the MCP toolset's lossy projection
(`title`, `parentId`, `owner`, `viewUrl`, `fileSize`, `canAddChildren`) plus
five REST-vocabulary flags the methods write (`starred`, `trashed`,
`folderColorRgb`, `copyRequiresWriterPermission`, `writersCanShare`). Tools
request only the toolset fields, so their outputs stay verbatim to the MCP
pages; methods request the superset so a write's effect is visible in its
own output.

## Deferred (issues)

- **#38 media beyond the toolset's base64 boundary**: content updates
  (`files.update` media), `files.download` + `operations.get` (long-running
  downloads for video and large blobs), resumable uploads, direct
  `files.export`.
- **#39 permission management** covers standalone REST permission methods
  and ownership transfer. The toolset exposes `get_file_permissions` and
  `share_file`.
- **#40 changes feed and watch channels**: `changes.*`, `files.watch`,
  `channels.stop`; a stdio server has no natural place to receive push
  notifications.

## Intentionally not exposed

- `teamdrives.*`: deprecated; `drives.*` is the replacement and is shipped.
- `files.generateIds`: useful only for the resumable-upload flows deferred in
  #38.
- `files.export` as a standalone method: `download_file_content`'s
  `exportMimeType` covers the format-choice path within the base64 boundary;
  the rest rides with #38.
- `files.listLabels` / `files.modifyLabels`: Workspace Labels administration,
  a taxonomy system of its own.
- `files.generateCseToken`: client-side encryption (Workspace CSE deployments
  only).
- `apps.*`: the user's installed Drive apps, an app-integration surface, not
  file work.
- `approvals.*` / `accessproposals.*`: Workspace approval workflows.
- `operations.get` / `channels.stop`: ride with #38 and #40 respectively.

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
