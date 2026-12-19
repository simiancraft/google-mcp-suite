# Calendar server

The Calendar MCP server, and the first replication of the canary shape proven
by [Gmail](../gmail/README.md) for the [google-mcp-suite](../../README.md)
pattern: `tools/` and `methods/` (verbs) over `entities/` (nouns), all zod,
each an `operation()` from the shared [`lib`](../lib) and served by `server()`
over an [`auth`](../auth) client.

## Capabilities

39<!-- count:calendar.operations --> operations across events, calendars, the user's calendar list, sharing,
availability, settings, and notification channels: read (`list_events`, `get_event`,
`list_event_changes`, `list_event_instances`), write (`create_event`,
`update_event`, `patch_event`, `quick_add_event`, `import_event`, `move_event`,
`respond_to_event`), scheduling (`suggest_time`, `query_free_busy`), calendar
management (`list_calendars`, `list_calendar_entries`, the calendars and
calendar-list-entry methods), sharing (`list_acl_rules`,
`get_acl_rule`, `add_acl_rule`, `update_acl_rule`, `patch_acl_rule`,
`delete_acl_rule`), account lookups (`get_colors`, `list_settings`,
`get_setting`), and change notifications (`watch_events`, `watch_calendar_entries`,
`watch_acl_rules`, `watch_settings`, `stop_channel`).

Use `list_event_changes` for resumable reads. Follow each `nextPageToken` with
`pageToken`, keeping the other parameters unchanged. Save the final page's
`nextSyncToken` and pass it as `syncToken` on the next read. A cancelled event
may have only an ID and status. If the token expires (HTTP 410), start a new
full read. For a timestamp filter, use `updatedMin` without `syncToken`.

`list_calendar_entries` resumes the same way. With `syncToken` it returns only
the entries changed since the checkpoint, always including hidden and removed
ones (`deleted: true`). Omit `minAccessRole` and `showOwnOrganizationOnly`,
and leave `showDeleted` and `showHidden` unset or true.

`list_acl_rules` resumes the same way: save the final page's `nextSyncToken`
and pass it as `syncToken` to read only the sharing rules changed since. A
revoked rule arrives with the role `none`; leave `showDeleted` unset or true.

`watch_events` asks Google to POST to a public HTTPS `address` whenever events
on a calendar change. You operate that receiver; this server opens and stops
channels and never receives or relays a notification. Choose a new `channelId`
for each channel and, optionally, a `token`. The address must be HTTPS; the
tool refuses any other URL before sending anything. Each POST has no body:
match its `X-Goog-Channel-ID` and `X-Goog-Channel-Token` headers to the
channel, then read what changed with `list_event_changes`, keeping the sync
token as your own checkpoint. Channels are not renewed automatically; before
the returned `expiration`, open a replacement with a new `channelId`. Keep the
returned `id` and `resourceId`, and pass them to `stop_channel` as `channelId`
and `resourceId` to end delivery.

`watch_acl_rules` opens the same kind of channel on a calendar's sharing: its
access control rules. It takes the calendar and the same channel fields, and
the same receiver, renewal, and `stop_channel` rules apply. After a
notification, read the rules again with `list_acl_rules`.

`watch_calendar_entries` and `watch_settings` open the same kind of channel on
the user's calendar list and Calendar settings. Both belong to the account, so
neither takes a `calendarId`. After a notification, read what changed with
`list_calendar_entries` or `list_settings` and the saved `syncToken`.
`watch_calendar_entries` also accepts the `list_calendar_entries` filters
(`minAccessRole`, `showDeleted`, `showHidden`, and `showOwnOrganizationOnly`);
Google does not document how they narrow notifications.

For `create_event`, use `attendees` with an `email` per guest. Set
`notificationLevel` to `ALL` to send invitations. The default is `NONE`.
Pass files as `attachments` with a `fileUrl` and optional `title`.
Use `guestPermissions` to control guest access and `AVAILABILITY_FREE`
for `availability` to leave time unblocked. For a working location, set
`eventType` to `WORKING_LOCATION` and specify `workingLocationProperties`
for an office or custom location. Omit reminder fields for calendar defaults,
supply `overrideReminders` with a method and minutes per entry to replace
them, or set `useDefaultReminders` to false alone to disable reminders.

For `update_event`, use `addedAttendees` and `removedAttendeeEmails` for guests,
and `addedAttachments` and `removedAttachmentFileUrls` for files. Omit reminder
fields to keep existing reminders or set `useDefaultReminders` to true alone
to restore calendar defaults. Notifications default to `NONE`. A new start
alone preserves duration. Supply both bounds when setting `allDay`, with an
exclusive end date for whole days. Include `timeZone` for local timestamps.
Setting `allDay` also switches an event between all-day and timed.

`patch_event` cannot make that switch. A patch merges `start` and `end` into
the stored bounds, and its input cannot clear the field of the form being
left, so Google refuses the request ("Invalid start time."). Give `patch_event`
bounds in the form the event already has.

`delete_event` and `respond_to_event` also default `notificationLevel` to
`NONE`. Set `ALL` or `EXTERNAL_ONLY` to email guests about the removal or
the response. `delete_event` returns the event as it was before removal.

For `suggest_time`, give the window bounds with a UTC offset or `Z`. Set
`timeZone` to apply working hours and weekends in a zone other than UTC.
If any requested calendar is missing or reports an error, the tool names
the affected calendars and returns no suggestions. Their availability is
unknown. Check IDs and sharing before retrying. Use `query_free_busy` to
inspect individual calendars if you need the partial results.

Use `import_event` to save a private copy of a default-type event. Supply
the original `iCalUID`, `start`, and `end`. The returned `id` is the Google
event ID for subsequent reads and edits.

On primary Google Workspace calendars, `get_calendar` returns `workingHours`
when available. With `update_calendar`, omit the field to keep the schedule,
or send the entire schedule with `workingHoursEnabled: true` and a nonempty
`availableTimes` list. Each period uses a lowercase weekday (`dayOfWeek`) and
minutes from midnight (`periodStart` inclusive, `periodEnd` exclusive).
To clear the schedule, send `workingHoursEnabled: false` inside `workingHours`
and omit `availableTimes` or pass `[]`.

Every operation carries the four MCP annotation hints. Marked destructive
(`destructiveHint`) are the removals (`delete_event`, `delete_calendar`,
`clear_calendar`, `remove_calendar_entry`, `delete_acl_rule`, `stop_channel`),
the three remaining sharing writes (`add_acl_rule`, `update_acl_rule`,
`patch_acl_rule`), which are not removals but standing grants of access, and
the four watches (`watch_events`, `watch_calendar_entries`, `watch_acl_rules`,
and `watch_settings`), whose channels keep notifying their address until they
expire or are stopped.

Those same three sharing writes and the four watches are the surface's only
open-world operations (`openWorldHint`), and are also non-idempotent, alongside
the creates (`create_event`, `create_calendar`, `quick_add_event`,
`import_event`). For the sharing writes the reason is `sendNotifications`:
Google enables sharing notifications by default, so a write may notify and a
replay may notify again. Access removal never notifies. The watches are
open-world because Google delivers to an external address the caller names.

The full, always-current list is [`CAPABILITIES.md`](./CAPABILITIES.md),
regenerated from the registries with `bun run capabilities`; what is implemented
versus Google's full surface is mapped in [`COVERAGE.md`](./COVERAGE.md). An MCP
client discovers the live surface, with input and output JSON Schema, from the
server's `tools/list`.

## Layout (`src/calendar/`)

```
index.ts        # server({ name, title, description, instructions, operations, client }); the bin entry
tools/          # MCP-sourced ops; registry.ts + one folder per tool
                #   <tool>/ index.ts + handler.ts + schema.ts + handler.test.ts
methods/        # REST-sourced ops; same construction
entities/       # PascalCase zod domain objects (Event, Calendar, ...)
lib/            # projections + pure helpers (event, datetime, suggest, ...)
```

Scopes are not declared here; every account is authorized once for the
front-loaded union in [`auth`](../auth) (`config.ts` `SCOPES`).

Tool vocabulary is lifted from Google's MCP reference pages
(`https://developers.google.com/workspace/calendar/api/v3/reference/mcp`,
GA), used for discovery only; the handlers reimplement over the
Calendar REST API.

## Run

Point your MCP client at one instance per account:

```json
{
  "mcpServers": {
    "calendar-personal": {
      "command": "google-mcp-calendar",
      "env": { "GOOGLE_MCP_ACCOUNT": "personal@example.com" }
    },
    "calendar-work": {
      "command": "google-mcp-calendar",
      "env": { "GOOGLE_MCP_ACCOUNT": "work@example.com" }
    }
  }
}
```

Or run it bare (debugging, smoke tests), bound by the same env var:

```sh
GOOGLE_MCP_ACCOUNT=personal@example.com google-mcp-calendar        # serve
GOOGLE_MCP_ACCOUNT=personal@example.com google-mcp-calendar auth   # authorize the account
```
