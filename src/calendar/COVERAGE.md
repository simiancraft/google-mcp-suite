# Calendar tool coverage

Tracks what this server exposes against Google's surface, so gaps are visible.
Two reference surfaces: the **MCP toolset** (Google's curated tool list,
[GA since 2026-11-24](https://developers.google.com/workspace/release-notes)) and the **discovery document** (every REST method).

- MCP reference: `https://developers.google.com/workspace/calendar/api/v3/reference/mcp`
- Discovery: `https://www.googleapis.com/discovery/v1/apis/calendar/v3/rest`

## Tools: the MCP toolset (`tools/`, 8<!-- count:calendar.tools --> of 9)

The registry implements 8<!-- count:calendar.tools --> of the nine tools on the MCP reference (`tools/`). Each
operation's `index.ts` cites its page. `search_events` is the gap: Google added
it to the toolset after this wing shipped, and it is a semantic-search contract
rather than a transcription of a REST method, so it is deferred to its own
issue rather than approximated with `list_events` text matching.

`list_events`, `get_event`, `list_calendars`, `suggest_time`, `create_event`,
`update_event`, `delete_event` ⚠️, `respond_to_event`.

Two of these are compositions, not transcriptions: `suggest_time` has no REST
equivalent (it is `freebusy.query` plus pure slot computation in
`lib/suggest.ts`), and `respond_to_event` is an `events.patch` of the
self-attendee's response status.

### Creating events

[`create_event`](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/create_event)
requires `summary`, `startTime`, and `endTime`, keeps the four GA annotation
hints, and returns the shared Event projection below. Write inputs exclude
output-only fields and `FROM_GMAIL`, which Google cannot create. The suite
retains `eventLabelId` and `eventLabelVersion` for existing REST label writes.

- GA deprecates `attendeeEmails` without specifying how to combine lists.
  Structured guests take priority. Legacy addresses add missing guests,
  comparing case-insensitively. REST manages organizer attendance. We do
  not guess the user's email or promise GA's automatic self-invitation.
- GA defaults notifications to `ALL`. Omitted and unspecified levels keep
  the suite's `NONE` default to avoid emailing guests on existing calls.
- Supply an offset, `Z`, or an explicit IANA `timeZone` for timed events.
  REST needs a zone for local times and recurrence. We do not look up the
  user's zone. Use a full Meet URL because REST entry points require a URI
  and the suite passes the value through without resolving bare IDs.
- [Calendar status events](https://developers.google.com/workspace/calendar/api/guides/calendar-status)
  require type-specific REST properties. Working locations default to home,
  public, and free. Birthdays default to private and free.
  Focus time and out of office default to busy and require
  timed bounds. Google validates explicit visibility and availability against
  the event type, account eligibility, and birthday recurrence constraints.

### Updating events

[`update_event`](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/update_event)
requires only `eventId`, defaults to the primary calendar, keeps all four
GA hints, and returns the shared Event below. As for creation, the suite
keeps REST label inputs, excludes output-only attendee fields, requires
a full Meet URL, and keeps `NONE` for omitted or unspecified notifications
to avoid sending unexpected mail (GA defaults to `ALL`).

- REST replaces lists. Remove entries first, keep existing metadata on
  duplicates, then add structured guests before deprecated
  `addedAttendeeEmails`. Match addresses case-insensitively and file URLs
  exactly. Refuse guest edits if Google reports a partial list.
- A start alone preserves elapsed duration or the number of whole days.
  An end alone changes only the end. Setting `allDay` requires both bounds.
  A zone alone changes the zone on both existing bounds. As for creation,
  supply an offset or IANA zone for local times because REST needs one
  and the suite does not fetch user settings.
- Omit reminder fields to preserve them. Overrides replace existing reminders
  and cannot accompany `useDefaultReminders: true`. False alone disables them.

### Listing events

[`list_events`](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/list_events)
accepts GA `eventType` names such as `FOCUS_TIME`. Google deprecates
`eventTypeFilter` without specifying precedence. We use it only when
`eventType` is absent and retain the six validated REST names for existing
callers. An empty effective filter or no filter requests regular, out-of-office,
focus-time, and Gmail events. Request birthdays and working locations explicitly.

We keep [REST pagination](https://developers.google.com/workspace/calendar/api/v3/reference/events/list)
(250 by default, up to 2500, versus GA's 100 and 250) to preserve existing
page sizes and token handling. REST offers ascending start times only, so
both start-time orders expand recurrences and `startTimeDesc` reverses each
page independently. To keep open-ended queries possible, omitted bounds
stay unbounded instead of defaulting to the next seven days. Supply RFC 3339
offsets or `Z` for explicit bounds. REST uses `timeZone` for the response
and cannot infer local input offsets. `fullText` delegates to REST `q`,
whose search fields and matching can differ from GA's verbatim AND search.
The response uses the shared Event projection described below.

### Reading one event

[`get_event`](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/get_event)
matches its page. It requires `eventId`, defaults `calendarId` to the
primary calendar, keeps the four GA hints, and returns the shared Event
projection below.

### Deleting events and responding to invitations

[`delete_event`](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/delete_event)
and [`respond_to_event`](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/respond_to_event)
take their pages' inputs with the same required fields, keep the four GA
hints, and return the shared Event below. Both accept the four GA
notification levels, and responses accept `declined`, `tentative`, and
`accepted`, as the page lists.

- GA defaults notifications to `ALL` for deletion and `EXTERNAL_ONLY` for
  responses. As for creation and updates, omitted and unspecified levels
  keep the suite's `NONE` default to avoid sending unexpected mail.
- REST deletion returns no body. `delete_event` returns the event as read
  immediately before removal, so `status` holds the earlier value. The
  page does not say which state GA returns.
- REST has no respond method. `respond_to_event` rewrites the account's own
  attendee entry and refuses when the account is not on the guest list.

### Listing calendars

[`list_calendars`](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/list_calendars)
matches its page. `pageSize` defaults to 100 and stops at 250, the four
GA hints are kept, and each calendar carries only `id`, `summary`,
`description`, and `timeZone` (see Calendar list views below).

### Scheduling with `suggest_time`

The [GA tool](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/suggest_time)
excludes inaccessible attendees and lists them in `omittedAttendees`. We
retain the all-attendee contract because existing callers can act on
`timeSlots` alone and would silently schedule around only part of the group.
A missing calendar or a nonempty calendar error list fails the whole call,
naming the affected IDs. This also applies when no calendars are readable.
There is no partial success or `omittedAttendees` field. A failure says
nothing about whether those attendees are free or busy.

On success, slots avoid the reported busy periods across all requested
calendars. An error-free calendar with an empty or absent busy list reports
no conflicts. Only intervals with both bounds participate. An empty slot
list means no slot fit the window and preferences.

The request fields, required inputs, preference fields, and four annotation
hints match GA. The local computation has these constraints.

- Use ISO 8601 bounds with an explicit offset or `Z`. We pass the bounds
  straight to REST and scan absolute instants locally. We do not resolve
  offsetless times in the user's account zone. The optional IANA `timeZone`
  governs preference checks and defaults to UTC to avoid a settings lookup.
- The scan emits consecutive slots of exactly `durationMinutes` (default 30)
  to fit as many meetings as possible in each gap. Duration and `pageSize`
  must be positive for progress and a useful result. The page defaults to
  five slots and caps at 50 to bound output.
- We retain GA's deprecated `startTime`, `endTime`, and `durationMinutes`
  for existing callers. The scan produces timed UTC instants only, so we
  keep one representation of each bound instead of duplicating it in GA's
  nested `start` and `end` objects.

## Methods: REST reference (`methods/`, 31<!-- count:calendar.methods -->)

Operations beyond the MCP toolset, sourced from the REST reference.

| Resource | Implemented |
|----------|-------------|
| events | `list_event_changes`, `list_event_instances`, `move_event`, `quick_add_event`, `import_event`, `patch_event`, `watch_events` ⚠️🌐 |
| calendars | `get_calendar`, `create_calendar`, `update_calendar`, `delete_calendar` ⚠️, `clear_calendar` ⚠️ |
| calendarList | `list_calendar_entries` (including incremental sync), `get_calendar_entry`, `add_calendar_entry`, `update_calendar_entry`, `remove_calendar_entry` ⚠️, `watch_calendar_entries` ⚠️🌐 |
| acl | `list_acl_rules` (including incremental sync), `get_acl_rule`, `add_acl_rule` ⚠️🌐, `update_acl_rule` ⚠️🌐, `patch_acl_rule` ⚠️🌐, `delete_acl_rule` ⚠️, `watch_acl_rules` ⚠️🌐 |
| freebusy | `query_free_busy` |
| colors | `get_colors` |
| settings | `list_settings` (including incremental sync), `get_setting`, `watch_settings` ⚠️🌐 |
| channels | `stop_channel` ⚠️ |

⚠️ = destructive (`destructiveHint`), which on this surface covers two of the
rubric's clusters in EXTENDING.md. Most are removals: `remove_calendar_entry`
⚠️ only unsubscribes (the calendar and its events are untouched, and re-adding
the entry reverses it), but a removal is annotated destructive, matching
Google's own `unlabel_message` precedent. `stop_channel` ⚠️ is a removal on the
same ground: it ends a channel's delivery. The three ACL writes that are not
removals are destructive as standing side effects instead, the `create_filter`
and `sheets/add_protected_range` cluster: a grant keeps conferring access until
something revokes it, and `owner` additionally confers control over the
calendar's own sharing. The four watches (`watch_events` ⚠️,
`watch_calendar_entries` ⚠️, `watch_acl_rules` ⚠️, and `watch_settings` ⚠️)
join that cluster: they remove nothing, but a channel keeps reporting the
watched resource's activity to an address until the channel expires or is
stopped.

🌐 = open-world (`openWorldHint`), and, on this surface, non-idempotent too.
The three ACL writes take `sendNotifications`, which Google defaults to
true, so these writes can send sharing notifications, potentially outside the
organization, and a replay can send another round. That puts them in the sends cluster rather
than its updates cluster. `delete_acl_rule` takes no such parameter, because
Google never notifies on access removal. The four watches are open-world
because Google delivers their notifications to an external HTTPS address the
caller names, and non-idempotent on the creates precedent: each call opens a
channel.

The tools additionally transcribe the Tool Annotations published on their MCP
pages (notably: `update_event` and `respond_to_event` are non-destructive per
Google).

Methods speak the REST vocabulary (`timeMin`, `maxResults`, `sendUpdates`)
while tools keep the MCP pages' vocabulary (`startTime`, `pageSize`,
`notificationLevel`); each folder mirrors its own source of truth.

**Method naming for REST `patch`:** methods take `update_*` (`update_calendar`,
`update_calendar_entry`) unless an MCP tool already holds that name, in which
case `patch_*` disambiguates; `events.patch` is `patch_event` because the
toolset owns `update_event`. The `acl` resource is the one place both names
appear side by side, because it is the one resource where both REST methods
ship (see below): `update_acl_rule` is `acl.update` and `patch_acl_rule` is
`acl.patch`.

**Intentionally not exposed:** the PUT methods (`events.update`,
`calendars.update`, `calendarList.update`) are skipped; the patch operations
supersede them (full-resource PUT over a lossy projection would clobber
unprojected fields).

**`acl.update` is the deliberate exception to that PUT policy.** The reason the
other PUTs are skipped does not hold for an ACL rule: `role` and `scope` are its
entire writable surface and both are projected, so a full replacement cannot
clobber a field the projection dropped (`etag` and `kind` are the only omissions,
neither writable). Both are therefore exposed, and they differ as Google
documents: `update_acl_rule` replaces and requires `scope`, while
`patch_acl_rule` leaves unset fields alone. The discovery document marks `role`
required for `acl.insert` alone, so `add_acl_rule` requires it and the two
edit methods do not.

**Resumable event reads.** `list_event_changes` uses [`events.list`](https://developers.google.com/workspace/calendar/api/v3/reference/events/list)
to page through events and resume with the final page's `nextSyncToken`.
A request with `syncToken` includes cancellations and rejects `updatedMin`
and `showDeleted: false`.

**Watch channels.** `watch_events` uses [`events.watch`](https://developers.google.com/workspace/calendar/api/v3/reference/events/watch),
`watch_acl_rules` uses [`acl.watch`](https://developers.google.com/workspace/calendar/api/v3/reference/acl/watch),
and `stop_channel` uses [`channels.stop`](https://developers.google.com/workspace/calendar/api/v3/reference/channels/stop);
the contract is under [Watch channels](#watch-channels) below.

**Account watch channels.** `watch_calendar_entries` uses [`calendarList.watch`](https://developers.google.com/workspace/calendar/api/v3/reference/calendarList/watch)
and `watch_settings` uses [`settings.watch`](https://developers.google.com/workspace/calendar/api/v3/reference/settings/watch).
Both watch a collection that belongs to the authorized user, so neither takes
a `calendarId`; the same contract applies.

**Calendar list views.** `list_calendars` returns the four MCP fields (id,
summary, description, and timeZone). `list_calendar_entries` returns the
per-user view, including access roles, primary status, visibility, colors,
and default reminders. It also resumes: follow each `nextPageToken`, save the
final page's `nextSyncToken`, and pass it as `syncToken` to read only the
entries changed since then. That read always includes entries hidden or
removed since the checkpoint (removed ones carry `deleted: true`), and skips
entries where only read-only calendar properties or ACLs changed. A request
with `syncToken` rejects `minAccessRole`, `showOwnOrganizationOnly` (true or
false), `showDeleted: false`, and `showHidden: false`. An expired token
answers HTTP 410; start a new full read.

**Also not exposed.** [`calendars.transferOwnership`](https://developers.google.com/workspace/calendar/api/v3/reference/calendars/transferOwnership)
requires `useAdminAccess=true` and a Google Workspace administrator with the
Manage Calendars privilege.

## The MCP Event projection and its gap-filler

Six tools and six methods share the [MCP Event output](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/get_event).
The projection groups conference entry points and guest permissions, keeps
attachment URLs and titles, and maps working locations to the MCP names.
Attachments without a required URL are skipped. Phone numbers come from
the dial-in URI. Toll status is absent without a recognized toll feature.
Attendee `optional` becomes `optionalAttendee`. Reminder overrides and
`useDefaultReminders` are independent, so explicit false survives even
without overrides. Missing values stay absent on sparse or cancelled events.

GA deprecates `conferenceUrl` and `transparency` and still lists both on
the Event. The suite keeps returning them. `conferenceUrl` mirrors the
video URI (including the legacy `hangoutLink` fallback), and
`transparency` remains alongside `availability` (opaque means busy,
transparent means free). For existing callers, `eventType` retains its
REST spelling (`focusTime`, where GA has `FOCUS_TIME`). `status`,
`visibility`, and attendee `responseStatus` pass REST values through, so
`visibility` can also be `confidential`, which the page omits. GA requires
a reminder `method`. The output leaves it absent when REST reports one
other than `email` or `popup`. The [REST event](https://developers.google.com/workspace/calendar/api/v3/reference/events)
only supplies `eventLabelId`, retained alongside `label.id`. The label name
and required background color need a separate calendar lookup, so the
output allows an ID alone. REST supplies neither the linked `taskId` nor
the working location's own `timeZone`. Both stay absent.

The projection omits etag, sequence, iCalUID, and extendedProperties.
Because `etag` is
omitted, the read-modify-write paths (`update_event` list and time edits,
`respond_to_event`) carry no `If-Match` concurrency guard; a lost update is
possible under concurrent edits, an accepted simplification for a single-agent
surface.

`patch_event` (methods/) is the fidelity gap-filler on the write side: it
exposes the REST fields the `update_event` tool cannot touch (recurrence,
status, the full attendee shape, and `extendedProperties`). The tool maps
`availability` to transparency and `guestPermissions` to REST guest flags.

## Custom event labels

Read `labelProperties.eventLabels` with `get_calendar` before editing labels.
`update_calendar` replaces the entire list when supplied. Keep the IDs of
labels you want to retain, omit the ID for a new label, and remove an entry
to delete it. An empty list clears all labels.

On `create_event`, `update_event`, and `patch_event`, pass the label's ID as
`eventLabelId` and set `eventLabelVersion` to 1. Google then ignores `colorId`.
Version 0 (the default) uses the indexed `colorId` instead. Event results
include `eventLabelId` when assigned.

## ACL sharing

Every `acl` method is implemented: `list_acl_rules`, `get_acl_rule`,
`add_acl_rule`, `update_acl_rule`, `patch_acl_rule`, `delete_acl_rule`, and
`watch_acl_rules` (its contract is under [Watch channels](#watch-channels)
below). Each sharing rule pairs an `AclRole` with an `AclScope`.

`list_acl_rules` resumes with the final page's `nextSyncToken`, passed back as
`syncToken`. A request with `syncToken` returns only the rules changed since,
includes revoked rules with the role `none`, and rejects `showDeleted: false`.

Four details are worth knowing before calling them, each checked against the
live API rather than inferred from the reference:

- **Reading the rules needs `writer` or `owner`.** Only those roles carry read
  access to a calendar's ACLs, so `list_acl_rules` against someone else's
  calendar commonly 403s even when its events are readable.
- **A rule's id derives from its scope** (`user:someone@example.com`,
  `domain:example.com`, or the bare `default`), so it can be constructed
  rather than looked up. Inserting a scope that already has a rule replaces
  that rule's role and does not conflict.
- **`AclScope` enforces the type/value pairing, because Google does not.**
  Sending `{"type": "default", "value": "someone@example.com"}` to `acl.insert`
  is accepted: the address is discarded, the scope comes back as
  `__public_principal__`, and the calendar is now public. A caller that meant
  to share with one person and mistyped the scope type would publish the
  calendar instead, so the union rejects that combination before it is sent.
- **`ruleId` and a body `scope` must agree**, and Google enforces it: an
  `acl.update` addressing `user:someone@example.com` while carrying a
  `default` scope is rejected with "Provided acl id is invalid." No local
  check duplicates that; the remote boundary already refuses it.

`AclRole` is sourced from the discovery document rather than the bundled
`@googleapis/calendar` types, which omit `writerWithoutPrivateAccess`.

## Watch channels

A watch channel makes Google send an HTTPS POST to an address whenever a
watched resource changes ([push notifications guide](https://developers.google.com/workspace/calendar/api/guides/push)).
The suite opens and stops channels. It neither receives nor relays a
notification: the caller supplies the address and operates the receiver
behind it, on the ruling in issue #20 (hosting a receiver would make the suite
a long-running public service, which neither the stdio servers nor
`google-mcp-host` are).

`watch_events` opens a channel on one calendar's events, optionally limited
to `eventTypes`. The channel fields are the shared `ChannelInput` entity, sent
as the request body apart from `calendarId` and the filter; the result is the
shared `Channel` entity. `stop_channel` ends any channel, whichever resource it
watches.

`watch_acl_rules` opens a channel on one calendar's access control rules, with
the same `ChannelInput` body and `Channel` result. `calendarId` is its only
other parameter, as on the `acl.watch` reference page; the discovery document
also lists the `acl.list` paging and sync parameters on this method, and they
are not exposed. After a notification, read the rules with `list_acl_rules`,
passing the saved `syncToken` to read only the rules changed since.

`watch_calendar_entries` opens a channel on the user's calendar list, and
`watch_settings` on the user's Calendar settings. Neither takes a
`calendarId`. Their reference pages list no parameters; the discovery
document accepts the matching list method's query parameters on each.
`watch_calendar_entries` sends the four calendar-list filters
(`minAccessRole`, `showDeleted`, `showHidden`, and `showOwnOrganizationOnly`)
as query parameters apart from the channel body. Google does not document how
they narrow notifications, so read the list after any notification.
`watch_settings` takes the channel fields alone: `settings.watch` has no
filters.

What the caller does around those operations:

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
  channel; later ones (`exists`) mean something changed. Read the change with
  the watched resource's resumable read: `list_event_changes`,
  `list_calendar_entries`, `list_acl_rules`, or `list_settings`.
- **Keep your own checkpoints.** The `nextSyncToken` from that read
  is the caller's to store between notifications; the suite stores nothing.
  Notifications can be dropped, so a periodic read from the saved token
  remains the source of truth.
- **Renew before expiry.** A channel ends at the returned `expiration` (Unix
  milliseconds) and is never renewed automatically. `ttl` requests a lifetime
  in seconds (the default is 604800, seven days) and Google may shorten it.
  Open a replacement with a new `channelId` before the old one expires, and
  expect an overlap in which both deliver.
- **Stop with the returned IDs.** Keep `id` and `resourceId` from the watch
  result and pass them to `stop_channel` as `channelId` and `resourceId`. Only
  the same account, through the same OAuth client, that opened a channel can
  stop it. Google answers with an empty body, so the result confirms the two
  IDs sent.

Three deliberate choices in the shapes: the delivery `type` is not an input,
because `web_hook` is the only mechanism Google offers; the request body's
optional absolute `expiration` (documented in the guide, not on the
`events.watch` reference page) is not exposed, since `ttl` is the reference
page's field for the same purpose; and no watch takes `maxResults`,
`pageToken`, or `syncToken`, which the discovery document accepts on every
watch but which shape a list response a watch never returns.
