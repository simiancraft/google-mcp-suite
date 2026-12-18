# Google Photos service plan (#97, #220)

## Goal

A user opens a Picker link and selects a phone photo of an HVAC data plate.
The agent can then read its metadata and fetch a full-size or scaled image
inline or to disk. Each `photos-*` instance serves four operations through
`google-mcp-photos`, the suite, and the HTTP host. Doctor checks access without
starting a selection. Done means a green check, generated capabilities,
adoption and coverage docs, and a live matrix for all four operations.
#225, #228, #231, and #232 track the limits and cleanup below.

## Domain context

Surveyed **2026-12-18**. This date applies to all references below.
Recheck the linked pages when transcribing each operation.

1. **Which photos can this client see?** The suite uses a user-authorized
   Desktop OAuth client ([provisioning](./PROVISIONING.md)). Google's
   [API changes](https://developers.google.com/photos/support/updates) removed
   `photoslibrary.readonly`, `photoslibrary`, and `photoslibrary.sharing` on
   2025-03-31, including for existing integrations. The current
   [authorization table](https://developers.google.com/photos/overview/authorization)
   offers no audience or verification tier that restores that access.
   Neither an External personal app nor an Internal deployment gains library
   search by acquiring consent. This is a documented eligibility check.
   No private Cloud project settings or account tokens were inspected.
2. **Search boundary.** Library
   [mediaItems.search](https://developers.google.com/photos/library/reference/rest/v1/mediaItems/search)
   with `photoslibrary.readonly.appcreateddata` covers only this app's creations.
   Its [filters](https://developers.google.com/photos/library/guides/apply-filters)
   include dates and ranges, media types, included and excluded categories,
   features, and archived state. An `albumId` query excludes filters.
   A phone camera upload belongs outside that set even when the account owns
   it. Picking it does not change its creator. Picker offers **none** of those
   search arguments. The human finds the plate in Google Photos and grants
   access to that selection. List supplies both metadata and the byte URL.
3. **One new grant.** Neither [SCOPES](./src/auth/config.ts) nor
   [doctor](./src/doctor/services.ts) includes Photos. Follow
   [Google setup](https://developers.google.com/photos/overview/configure-your-app)
   to enable **Photos Picker API** (`photospicker.googleapis.com`) in the
   Desktop client's project. Declare only
   `https://www.googleapis.com/auth/photospicker.mediaitems.readonly` for Photos
   in Data Access and the shared B1 union before authorization. Keep existing
   scopes. Every existing account needs fresh consent via
   `google-mcp-doctor auth <account>`. Refresh alone cannot add the scope.
   Use `authorizedClient(account)`, `runAuthFlow`, and `isInvalidGrant` as in
   [Docs](./src/docs/service.ts). Bind identity at startup or by host session.
   Never accept an account or bearer token as a method argument.
4. **Human completion is asynchronous.** The
   [session](https://developers.google.com/photos/picker/reference/rest/v1/sessions)
   returns string `id` and `pickerUri`, timestamp `expireTime`, optional
   `pickingConfig`, boolean `mediaItemsSet`, and pending-only `pollingConfig`.
   Open the URI in the owning user's browser outside an iframe. Pass `id` as
   `sessionId` on subsequent calls. Only true means ready. While false or
   omitted, honor duration strings `pollInterval` and `timeoutIn` (for example
   `"2s"` and `"60s"`). Stop at timeout, including `"0s"`, or expiry.
   Done invalidates the picking link. Surface invalid, missing, or expired
   sessions and require explicit creation for a new selection. Never replay
   creation automatically, including during auth recovery.
5. **Metadata travels with the page.** Use the
   [PickedMediaItem](https://developers.google.com/photos/picker/reference/rest/v1/mediaItems)
   shape below as a synthetic fixture shared by #225 and #228. Preserve
   RFC 3339 `createTime`, integer dimensions, optional camera fields, and
   available `photoMetadata` or `videoMetadata`. Types are `PHOTO`, `VIDEO`,
   and `TYPE_UNSPECIFIED`. Do not infer a download mode for unknown types.

   ```json
   {
     "id": "plate-1",
     "createTime": "2026-08-02T15:00:00Z",
     "type": "PHOTO",
     "mediaFile": {
       "filename": "plate.jpg",
       "mimeType": "image/jpeg",
       "baseUrl": "https://lh3.googleusercontent.com/p/fixture",
       "mediaFileMetadata": {
         "width": 4032, "height": 3024,
         "cameraMake": "Example", "cameraModel": "Phone"
       }
     }
   }
   ```

6. **Bytes require a second authenticated GET.** Follow the
   [media guide](https://developers.google.com/photos/picker/guides/media-items).
   For the plate append `=d` to `mediaFile.baseUrl` for full size (location
   EXIF stripped), or `=w1200-h900` for an aspect-preserving fit. Require both
   dimensions together, bounded to 1..16383 pixels. For video bytes require
   `mediaFile.mediaFileMetadata.videoMetadata.processingStatus` equal to
   `READY` and use `=dv` alone (high-quality transcode). Image parameters on
   video produce thumbnails. Google also documents optional crop `-c`,
   thumbnail overlay removal `-no`, and motion photo video access via `=dv`.
   Build suffixes from typed inputs. Send the account's OAuth bearer only to
   validated HTTPS media destinations such as the documented
   `lh3.googleusercontent.com`. Reject lookalikes, userinfo, unexpected ports,
   and browser links. Disable automatic redirects and validate each target
   before forwarding credentials. Keep URLs and tokens out of logs. Base URLs
   last about 60 minutes and can fail sooner. Re-list while authorized or
   restart selection if expired.
7. **Doctor has no ID-free read.** Use the public sessions.get endpoint with
   a fixed nonexistent session ID. Accept a clean Google API 404
   `NOT_FOUND` (missing or unowned) as evidence the request passed auth and
   enablement, never as evidence of selection. Reject generic HTTP 404s,
   malformed requests, 401s, 403s (including disabled API, missing scope,
   or expired access), quota errors, and transport failures. Verify the
   sentinel on a consented test account before shipping. Never POST in doctor.

## Operation list

The [Picker REST index](https://developers.google.com/photos/picker/reference/rest)
and [v1 discovery](https://photospicker.googleapis.com/$discovery/rest?version=v1)
(revision `20261216`) show two resources and four RPCs. Ship three RPCs and
one media GET helper. All four use the Picker scope above. Use the linked
method or guide as `_meta['com.simiancraft.google-mcp/source']`.

| tools/ reference | Mapping |
| --- | --- |
| No Photos toolset found in the [Google MCP catalog](https://developers.google.com/workspace/guides/mcp-server-tools) or Picker reference | Zero tools. Omit the folder. Any future tools retain Google MCP names, arguments, and annotations verbatim. |

Methods use snake_case verbs and nouns with REST field names. Session names
refer only to Picker sessions in this service. Listing is selection-specific.
Download consumes a picked file. Hints follow [EXTENDING.md](./EXTENDING.md)
in read-only, destructive, idempotent, and open-world order, including
[Gmail's disk option precedent](./src/gmail/methods/download_attachment/index.ts).

| methods/ wire name | Source and request under https://photospicker.googleapis.com/v1 | Result and constraints | Hints |
| --- | --- | --- | --- |
| `create_picker_session` | [sessions.create](https://developers.google.com/photos/picker/reference/rest/v1/sessions/create) POST /sessions with `{}` or `pickingConfig.maxItemCount` (int64 string, default and max 2000) | PickingSession. Report inactive Photos account or session quota errors. | F F F F |
| `get_session` | [sessions.get](https://developers.google.com/photos/picker/reference/rest/v1/sessions/get) GET /sessions/{sessionId} | One PickingSession per poll | T F T F |
| `list_picked_media_items` | [mediaItems.list](https://developers.google.com/photos/picker/reference/rest/v1/mediaItems/list) GET /mediaItems with required `sessionId`, optional `pageSize` (default 50, max 100), and `pageToken` | `mediaItems[]` and optional `nextPageToken`. Follow tokens even after empty pages. On `FAILED_PRECONDITION` resume polling. | T F T F |
| `download_media_item` | [Media GET](https://developers.google.com/photos/picker/guides/media-items) at the picked item's URL outside the REST root. Accept the item above, optional `width` and `height`, and optional `savePath`. | Return `id`, byte `size`, and base64url `data`, or `path` in place of data. Enforce shared `MAX_DOWNLOAD_BYTES` (25 MiB) on declared and actual bytes before output or file write. | T F T F |

## Deferrals as issues

- #97 and #225 exclude Library search, uploads, album management, and
  sharing. No Library grant or standalone Picker item-get endpoint is needed.
- #223 covers Desktop selection. Omit limited-input device `requestId` and
  allowlisted UI switches. #228 covers byte delivery. Leave optional crop,
  overlay controls, motion components, and oversized transfers outside v1.
- #231 owns out-of-band [sessions.delete](https://developers.google.com/photos/picker/reference/rest/v1/sessions/delete)
  (DELETE /v1/sessions/{sessionId}, empty success) for disposable sessions
  after downloads. No public deletion method in #97. #232 records exclusions
  and counts in COVERAGE.md.

## File trees and commit sequence

Before (relevant paths only)

```text
package.json, bun.lock, PROVISIONING.md
src/
  auth/config{,.test}.ts
  doctor/services{,.test,.probe.test}.ts
  docs/service.ts
  gmail/methods/download_attachment/
  suite/dispatch.ts
  host/services.ts
```

After (retain the above, update shared registrations, and add)

```text
src/photos/
  client.ts, service.ts, index.ts, instructions.ts, operation.ts
  capabilities.ts, CAPABILITIES.md, operations.test.ts, README.md, COVERAGE.md
  entities/{PickingSession,PickedMediaItem}.ts
  methods/
    registry.ts
    create_picker_session/
    get_session/
    list_picked_media_items/
    download_media_item/
      (each method has index.ts, schema.ts, handler.ts, and handler.test.ts)
```

Run `bun run check` at **every commit**. Regenerate with `bun run capabilities`
on each registry change and require a clean second run. Follow #97's order.

| Commit | Additional gate |
| --- | --- |
| #220 docs(photos) plan | Review Phases 0 and 1 and trace the plate fixture to bytes. |
| #221 feat(photos) scaffold | Stage grant, tests, provisioning, and doctor attribution with implemented false. Verify fake account isolation, authenticated request client, `mergeOperations(methods)`, one REST Method section, zero listed operations, and no bin. |
| #223 feat(photos) sessions | Add binder and `pinOperationSurface` with first operations. Pin two names, sources, and hint sets. Test pending, ready, and error responses. |
| #225 feat(photos) listing | Test pagination, absent metadata, premature list, and no search arguments. Extend surface pins. |
| #228 feat(photos) download | Independently after #223, test fixture URLs, bytes, disk parity, redirects, expiry, and limits. Extend pins to match landed methods. |
| #230 feat(doctor) publish after both | Flip implemented, bin, suite dispatch, and host service import together. Mock probe outcomes in services.probe.test.ts. Check drift tests, built dispatch, and doctor per consented account. |
| #231 live verification | Exercise built stdio on a dedicated test account and complete matrix before documentation. |
| #232 docs(photos) adoption | Check links, CLI, generated counts, matrix references, and served instruction names. |
| #232 docs(photos) retire plan | Confirm no dangling references. |

## Verification checklist

- [ ] Stub exact request parameters and parse every output with its schema.
      Pin four methods, zero MCP transcriptions, sources, and all hints.
- [ ] With `GOOGLE_MCP_ACCOUNT` set, drive `dist/photos/index.js` over MCP
      stdio. Pick a disposable plate fixture, poll, page, compare metadata,
      check full-size and resized dimensions, and compare file and inline bytes.
      Delete only that session and test files. Keep private URLs out of reports.
- [ ] Open the #231 operational matrix following #7, record dated results,
      safe IDs, cleanup, and quirks, and tick every unit and live box.
- [ ] Update service and root docs, instructions, icon, package metadata,
      README and ADOPTING totals, AGENTS layout, provisioning links, version,
      matrix citations, and stale service lists per the playbook.
- [ ] Delete this plan.
