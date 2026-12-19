# Calendar tools compared with the eight GA pages

- Head: `711dcdf348846d8cb16745aa72dead2f907a232e`
- Base: `69903481c6604c67ea4fdb499388a45d60767060` (the merge base with `main`)
- Pages fetched: 2026-12-19T08:12Z with curl, from `https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/<tool>`
- Method: `ga-parse.py` turns each page's field tables into an inventory and checks every table against the page's own JSON representation block (109 tables, 0 disagreements, exit 0). `compare-ga.ts` then walks each tool's registered schema, as `z.toJSONSchema` emits it for `tools/list`, against that inventory: field presence through every nested message, repeated or single, JSON type, required inputs, deprecation flags, enum and listed values, and the four annotation hints. It calls no handler and no network.
- The inventory rebuilt from this fetch is byte-identical to the stored `ga-fields.json` linked under Re-run (sha256 `f00a32db59c26499d02c17afce98aa48e22ecdbb046eb238bf5f2cb35155f128`), so the pages' field tables have not changed since that capture.

## Page hashes (sha256 of the fetched HTML) and "Last updated" dates

The raw HTML carries per-request markup, so these hashes identify this fetch and are not expected to repeat; the inventory hash above is the stable one.

| Page | Last updated | sha256 |
|---|---|---|
| get_event | 2026-11-24 UTC | `4ccef5cb1b8aa264dfb90a66a5102a3e24ab8b8135894cc7c599e9d6a74233bc` |
| delete_event | 2026-11-24 UTC | `b77b0c6e5e6d90043b92b34ddde8c26cc065860f9f79833b75fbbda5365ade3f` |
| respond_to_event | 2026-11-24 UTC | `6b305bcda16474930eeb357d6abf8c69b98cebb6b9269d306c96645b6a3b4668` |
| list_calendars | 2026-11-24 UTC | `e7868a142903a72a0fd9b5a2d9e816b747275e428d9136e612090607dbd80f46` |
| create_event | 2026-11-27 UTC | `86079bf01fb439b6bec168e2ca7d91066f263776403bc44a46a67abc92a90297` |
| update_event | 2026-11-27 UTC | `96ab813bfa157674fb8058d222b36f3b4d4298c651a0780de91fcf0d23671b3b` |
| list_events | 2026-11-24 UTC | `8056330d141490dc6b8d7143201e6b580ce9c4e4ada0176606ce045d6fac2088` |
| suggest_time | 2026-11-27 UTC | `3d268cf67704e021f3f343da4b5dd262f365c1cc1305a4f442366c1ffe6f6ee7` |

## Re-run

1. Check out the commit, then `bun install --frozen-lockfile`.
2. Copy [`compare-ga.ts`](https://github.com/simiancraft/google-mcp-suite/raw/ed7fb99fce71b6109a91d4c9c98f6973cbe21ab7/evidence/00400-2026-12-19-calendar-ga-contracts-881ee0e-compare-ga.ts) and [`ga-fields.json`](https://github.com/simiancraft/google-mcp-suite/raw/ed7fb99fce71b6109a91d4c9c98f6973cbe21ab7/evidence/00400-2026-12-19-calendar-ga-contracts-881ee0e-ga-fields.json) to the repository root.
3. `bun compare-ga.ts ga-fields.json`
4. To rebuild the inventory from freshly fetched pages: save each page as `<tool>.html`, then `python3 -I` [`ga-parse.py`](https://github.com/simiancraft/google-mcp-suite/raw/ed7fb99fce71b6109a91d4c9c98f6973cbe21ab7/evidence/00400-2026-12-19-calendar-ga-contracts-881ee0e-ga-parse.py) `get_event.html delete_event.html respond_to_event.html list_calendars.html create_event.html update_event.html list_events.html suggest_time.html > ga-fields.json`.

The three tool files do not depend on the commit under comparison and are cited where they were first stored; their sha256 values are in the sidecars beside them.

## Base to head

The unified diff of the two reports (`bun compare-ga.ts ga-fields.json` at base, then at head).

```diff
--- base
+++ head
@@ -30,18 +30,14 @@
 
 Annotations: equal (readOnlyHint=false, destructiveHint=true, idempotentHint=true, openWorldHint=false)
 
-### input (DeleteEventRequest): 1 difference
+### input (DeleteEventRequest): 0 differences
 
 Defaults the page states, beside what the suite declares for the same input:
 
 | Path | GA default | Suite `default` | Suite description |
 |---|---|---|---|
 | `calendarId` | primary calendar | (no `default` keyword) | The calendar ID of the event to delete. The default is the user's primary calendar. |
-| `notificationLevel` | ALL | (no `default` keyword) | Which email notification should be sent for this event update: NONE (the default, no notifications), EXTERNAL_ONLY (attendees outside Google Calendar only), or ALL (all attendees). |
-
-| Path | Aspect | GA page | Suite wire schema |
-|---|---|---|---|
-| `notificationLevel` | enum values | NOTIFICATION_LEVEL_UNSPECIFIED, NONE, EXTERNAL_ONLY, ALL | NONE, EXTERNAL_ONLY, ALL |
+| `notificationLevel` | ALL | (no `default` keyword) | Which email notification should be sent for this event update: NONE (also the default when unspecified, no notifications), EXTERNAL_ONLY (attendees outside Google Calendar only), or ALL (all attendees). |
 
 ### output (Event): 7 differences
 
@@ -53,18 +49,14 @@
 
 Annotations: equal (readOnlyHint=false, destructiveHint=false, idempotentHint=true, openWorldHint=false)
 
-### input (RespondToEventRequest): 1 difference
+### input (RespondToEventRequest): 0 differences
 
 Defaults the page states, beside what the suite declares for the same input:
 
 | Path | GA default | Suite `default` | Suite description |
 |---|---|---|---|
 | `calendarId` | primary calendar | (no `default` keyword) | The calendar ID of the event to respond to. The default is the user's primary calendar. |
-| `notificationLevel` | EXTERNAL_ONLY | (no `default` keyword) | Which email notification should be sent for this event update: NONE (the default, no notifications), EXTERNAL_ONLY (attendees outside Google Calendar only), or ALL (all attendees). |
-
-| Path | Aspect | GA page | Suite wire schema |
-|---|---|---|---|
-| `notificationLevel` | enum values | NOTIFICATION_LEVEL_UNSPECIFIED, NONE, EXTERNAL_ONLY, ALL | NONE, EXTERNAL_ONLY, ALL |
+| `notificationLevel` | EXTERNAL_ONLY | (no `default` keyword) | Which email notification should be sent for this event update: NONE (also the default when unspecified, no notifications), EXTERNAL_ONLY (attendees outside Google Calendar only), or ALL (all attendees). |
 
 ### output (Event): 7 differences
 
@@ -84,12 +76,7 @@
 |---|---|---|---|
 | `pageSize` | 100, max 250 | (no `default` keyword) | Maximum number of entries returned on one result page (default 100, max 250). |
 
-### output (ListCalendarsResponse): 2 differences
-
-| Path | Aspect | GA page | Suite wire schema |
-|---|---|---|---|
-| `calendars[].labelProperties` | field | absent | present |
-| `calendars[].workingHours` | field | absent | present |
+### output (ListCalendarsResponse): 0 differences
 
 ## create_event
 
@@ -218,4 +205,4 @@
 | `timeSlots[].end` | field | present | absent |
 | `omittedAttendees` | field | present | absent |
 
-Total difference rows: 68
+Total difference rows: 64
```

The four rows that close are the three corrections: the `notificationLevel` enum on `delete_event` and on `respond_to_event`, and the two extra `list_calendars` output fields. The other changed lines are the `notificationLevel` description on the same two tools.

## Where each remaining difference row is explained

64 rows at head. 42 of them are the 7 shared Event rows, repeated on the six tools that return an Event (`list_events` shows them under `events[]`).

| Rows | Difference | Explained in COVERAGE at head |
|---|---|---|
| 6 | Event `eventLabelId` is present in the suite and absent from GA | [lines 252 to 255](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L252-L255) |
| 18 | Event `status`, `visibility`, and `attendees[].responseStatus` are free strings; GA lists values in prose | [lines 248 to 250](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L248-L250) |
| 12 | GA marks Event `transparency` and `conferenceUrl` deprecated; the suite's schema carries no `deprecated` flag | [lines 243 to 247](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L243-L247) |
| 6 | Event `eventType` is a free string in REST spelling; GA has an upper-case enum | [lines 247 to 248](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L247-L248) |
| 2 | `create_event` accepts `eventLabelId` and `eventLabelVersion` | [lines 31 to 32](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L31-L32) |
| 5 | `create_event` does not accept attendee `id`, `organizer`, `self`, `comment`, or working location `timeZone`; the page marks all five "Output only." | [lines 30 to 31](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L30-L31) |
| 1 | `create_event` `eventType` has no `FROM_GMAIL` | [lines 30 to 31](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L30-L31) |
| 6 | `update_event`: the same two label inputs and four output-only attendee fields | [lines 55 to 58](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L55-L58) |
| 1 | `list_events` `eventTypeFilter` keeps six REST names; GA types it a free string | [lines 75 to 78](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L75-L78) |
| 3 | GA marks `suggest_time` slot `startTime`, `endTime`, and `durationMinutes` deprecated; no flag in the suite | [lines 151 to 152](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L151-L152) |
| 2 | `suggest_time` slots have no nested `start` and `end` | [lines 152 to 154](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L152-L154) |
| 1 | `suggest_time` has no `omittedAttendees` | [lines 126 to 133](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L126-L133) |
| 1 | `list_events` `accessRole` | No COVERAGE sentence, and none is needed: both sides type it a plain string, and the suite's description lists the same six values the page lists. The row exists because the comparison flags any prose value list the wire schema does not enforce. |

## Defaults the pages state

The comparison prints these beside the suite's schema but does not count them as rows, because the suite declares no `default` keyword anywhere; each default lives in a handler. Its pattern matches "Default: x" and "(default x"; a wider search of every input description for "default", "unset", "omitted", and "empty" found four more statements, listed last.

| Page default | Suite | Status |
|---|---|---|
| `calendarId`: primary calendar (six tools) | `args.calendarId ?? 'primary'` in each handler | Same |
| `list_calendars` `pageSize`: 100, max 250 | Sends `maxResults: 100`; rejects 251 | Same |
| `suggest_time` `durationMinutes` 30 and `preferences.pageSize` 5 | Same values in the descriptions; [lines 147 to 150](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L147-L150) | Same; read, not run |
| `notificationLevel`: `ALL` on create, update, and delete; `EXTERNAL_ONLY` on respond | `NONE` | Differs; [lines 38 to 39](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L38-L39), [57 to 58](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L57-L58), and [108 to 110](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L108-L110) |
| `list_events` `pageSize`: 100, max 250 | 250, max 2500 | Differs; [lines 81 to 83](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L81-L83) |
| `list_events` `startTime` now and `endTime` seven days later | Unbounded | Differs; [lines 85 to 86](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L85-L86) |
| Attendee `resource` false, `optionalAttendee` false, `additionalGuests` 0; `addGoogleMeetUrl` false; `visibility` default | Nothing sent when omitted, so Google's REST default applies | Not re-verified against the REST reference here |
| `useDefaultReminders`: false when `overrideReminders` is set, otherwise true (create) | `src/calendar/lib/event-write.ts` sends `useDefault: false` with overrides and omits `reminders` otherwise | Same; read, not run |
| `timeZone`: "the server resolves the user's time zone automatically" (create, update, list, suggest) | No lookup of the user's zone | Differs; [lines 40 to 42](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L40-L42), [66 to 68](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L66-L68), [87 to 88](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L87-L88), and [143 to 146](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L143-L146) |
| `list_events` `eventType` empty: DEFAULT, OUT_OF_OFFICE, FOCUS_TIME, and FROM_GMAIL | The same four | Same per [lines 78 to 79](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L78-L79); read, not run |
| `list_events` `orderBy`: `default`, an unspecified but deterministic order | `args.orderBy ?? 'default'` in the handler, which sends no REST `orderBy` | Same; read, not run |

## What this comparison does not see

- Description wording, and numeric bounds stated only in prose.
- Output requiredness, except where a row above names it. The page marks a reminder `method` "Required"; COVERAGE [lines 250 to 252](https://github.com/simiancraft/google-mcp-suite/blob/711dcdf348846d8cb16745aa72dead2f907a232e/src/calendar/COVERAGE.md#L250-L252) records that the suite can leave it absent.
- The live GA server. These are Google's rendered reference pages.

# Full report at head

## get_event

Page: https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/get_event

Annotations: equal (readOnlyHint=true, destructiveHint=false, idempotentHint=true, openWorldHint=false)

### input (GetEventRequest): 0 differences

Defaults the page states, beside what the suite declares for the same input:

| Path | GA default | Suite `default` | Suite description |
|---|---|---|---|
| `calendarId` | primary calendar | (no `default` keyword) | The calendar ID to get the event from. The default is the user's primary calendar. |

### output (Event): 7 differences

| Path | Aspect | GA page | Suite wire schema |
|---|---|---|---|
| `eventLabelId` | field | absent | present |
| `status` | values (GA types it string and lists them in prose) | confirmed, tentative, cancelled | (free string) |
| `transparency` | deprecated | true | false |
| `visibility` | values (GA types it string and lists them in prose) | default, public, private | (free string) |
| `attendees[].responseStatus` | values (GA types it string and lists them in prose) | needsAction, declined, tentative, accepted | (free string) |
| `conferenceUrl` | deprecated | true | false |
| `eventType` | enum values | EVENT_TYPE_UNSPECIFIED, DEFAULT, OUT_OF_OFFICE, FOCUS_TIME, WORKING_LOCATION, BIRTHDAY, FROM_GMAIL | (free string) |

## delete_event

Page: https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/delete_event

Annotations: equal (readOnlyHint=false, destructiveHint=true, idempotentHint=true, openWorldHint=false)

### input (DeleteEventRequest): 0 differences

Defaults the page states, beside what the suite declares for the same input:

| Path | GA default | Suite `default` | Suite description |
|---|---|---|---|
| `calendarId` | primary calendar | (no `default` keyword) | The calendar ID of the event to delete. The default is the user's primary calendar. |
| `notificationLevel` | ALL | (no `default` keyword) | Which email notification should be sent for this event update: NONE (also the default when unspecified, no notifications), EXTERNAL_ONLY (attendees outside Google Calendar only), or ALL (all attendees). |

### output (Event): 7 differences

The same 7 rows as get_event (the shared Event).

## respond_to_event

Page: https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/respond_to_event

Annotations: equal (readOnlyHint=false, destructiveHint=false, idempotentHint=true, openWorldHint=false)

### input (RespondToEventRequest): 0 differences

Defaults the page states, beside what the suite declares for the same input:

| Path | GA default | Suite `default` | Suite description |
|---|---|---|---|
| `calendarId` | primary calendar | (no `default` keyword) | The calendar ID of the event to respond to. The default is the user's primary calendar. |
| `notificationLevel` | EXTERNAL_ONLY | (no `default` keyword) | Which email notification should be sent for this event update: NONE (also the default when unspecified, no notifications), EXTERNAL_ONLY (attendees outside Google Calendar only), or ALL (all attendees). |

### output (Event): 7 differences

The same 7 rows as get_event (the shared Event).

## list_calendars

Page: https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/list_calendars

Annotations: equal (readOnlyHint=true, destructiveHint=false, idempotentHint=true, openWorldHint=false)

### input (ListCalendarsRequest): 0 differences

Defaults the page states, beside what the suite declares for the same input:

| Path | GA default | Suite `default` | Suite description |
|---|---|---|---|
| `pageSize` | 100, max 250 | (no `default` keyword) | Maximum number of entries returned on one result page (default 100, max 250). |

### output (ListCalendarsResponse): 0 differences

## create_event

Page: https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/create_event

Annotations: equal (readOnlyHint=false, destructiveHint=false, idempotentHint=false, openWorldHint=false)

### input (CreateEventRequest): 8 differences

Defaults the page states, beside what the suite declares for the same input:

| Path | GA default | Suite `default` | Suite description |
|---|---|---|---|
| `attendees[].resource` | false | (no `default` keyword) | Whether the attendee is a resource, such as a meeting room. |
| `attendees[].optionalAttendee` | false | (no `default` keyword) | Whether this is an optional attendee. |
| `attendees[].additionalGuests` | 0 | (no `default` keyword) | Number of additional guests. |
| `calendarId` | primary calendar | (no `default` keyword) | The calendar ID to create the event on. The default is the user's primary calendar. |
| `notificationLevel` | ALL | (no `default` keyword) | Which email notification should be sent for this event update: NONE (also the default when unspecified, no notifications), EXTERNAL_ONLY (attendees outside Google Calendar only), or ALL (all attendees). |
| `addGoogleMeetUrl` | false | (no `default` keyword) | Whether to create a Google Meet URL for the event. |
| `visibility` | value | (no `default` keyword) | Visibility of the event: default, public, or private. |

| Path | Aspect | GA page | Suite wire schema |
|---|---|---|---|
| `eventLabelId` | field | absent | present |
| `eventLabelVersion` | field | absent | present |
| `attendees[].id` | field | present | absent |
| `attendees[].organizer` | field | present | absent |
| `attendees[].self` | field | present | absent |
| `attendees[].comment` | field | present | absent |
| `eventType` | enum values | EVENT_TYPE_UNSPECIFIED, DEFAULT, OUT_OF_OFFICE, FOCUS_TIME, WORKING_LOCATION, BIRTHDAY, FROM_GMAIL | EVENT_TYPE_UNSPECIFIED, DEFAULT, OUT_OF_OFFICE, FOCUS_TIME, WORKING_LOCATION, BIRTHDAY |
| `workingLocationProperties.timeZone` | field | present | absent |

### output (Event): 7 differences

The same 7 rows as get_event (the shared Event).

## update_event

Page: https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/update_event

Annotations: equal (readOnlyHint=false, destructiveHint=false, idempotentHint=true, openWorldHint=false)

### input (UpdateEventRequest): 6 differences

Defaults the page states, beside what the suite declares for the same input:

| Path | GA default | Suite `default` | Suite description |
|---|---|---|---|
| `addedAttendees[].resource` | false | (no `default` keyword) | Whether the attendee is a resource, such as a meeting room. |
| `addedAttendees[].optionalAttendee` | false | (no `default` keyword) | Whether this is an optional attendee. |
| `addedAttendees[].additionalGuests` | 0 | (no `default` keyword) | Number of additional guests. |
| `calendarId` | primary calendar | (no `default` keyword) | The calendar ID of the event to update. The default is the user's primary calendar. |
| `notificationLevel` | ALL | (no `default` keyword) | Send email to NONE (also the default when unspecified), EXTERNAL_ONLY, or ALL attendees. |
| `visibility` | value | (no `default` keyword) | Visibility of the event: default, public, or private. |

| Path | Aspect | GA page | Suite wire schema |
|---|---|---|---|
| `eventLabelId` | field | absent | present |
| `eventLabelVersion` | field | absent | present |
| `addedAttendees[].id` | field | present | absent |
| `addedAttendees[].organizer` | field | present | absent |
| `addedAttendees[].self` | field | present | absent |
| `addedAttendees[].comment` | field | present | absent |

### output (Event): 7 differences

The same 7 rows as get_event (the shared Event).

## list_events

Page: https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/list_events

Annotations: equal (readOnlyHint=true, destructiveHint=false, idempotentHint=true, openWorldHint=false)

### input (ListEventsRequest): 1 difference

Defaults the page states, beside what the suite declares for the same input:

| Path | GA default | Suite `default` | Suite description |
|---|---|---|---|
| `calendarId` | primary calendar | (no `default` keyword) | The calendar ID to list events from. The default is the user's primary calendar. |
| `pageSize` | 100 | (no `default` keyword) | Maximum number of events returned on one result page (default 250, max 2500). |
| `startTime` | now | (no `default` keyword) | Lower bound (exclusive) for an event's end time, as an ISO 8601 timestamp. |
| `endTime` | startTime + 7 days | (no `default` keyword) | Upper bound (exclusive) for an event's start time, as an ISO 8601 timestamp. |

| Path | Aspect | GA page | Suite wire schema |
|---|---|---|---|
| `eventTypeFilter` | values (GA types it string and lists them in prose) | (free string) | default, outOfOffice, focusTime, workingLocation, birthday, fromGmail |

### output (ListEventsResponse): 8 differences

| Path | Aspect | GA page | Suite wire schema |
|---|---|---|---|
| `accessRole` | values (GA types it string and lists them in prose) | none, freeBusyReader, reader, writerWithoutPrivateAccess, writer, owner | (free string) |
| `events[].eventLabelId` | field | absent | present |
| `events[].status` | values (GA types it string and lists them in prose) | confirmed, tentative, cancelled | (free string) |
| `events[].transparency` | deprecated | true | false |
| `events[].visibility` | values (GA types it string and lists them in prose) | default, public, private | (free string) |
| `events[].attendees[].responseStatus` | values (GA types it string and lists them in prose) | needsAction, declined, tentative, accepted | (free string) |
| `events[].conferenceUrl` | deprecated | true | false |
| `events[].eventType` | enum values | EVENT_TYPE_UNSPECIFIED, DEFAULT, OUT_OF_OFFICE, FOCUS_TIME, WORKING_LOCATION, BIRTHDAY, FROM_GMAIL | (free string) |

## suggest_time

Page: https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/suggest_time

Annotations: equal (readOnlyHint=true, destructiveHint=false, idempotentHint=true, openWorldHint=false)

### input (SuggestTimeRequest): 0 differences

Defaults the page states, beside what the suite declares for the same input:

| Path | GA default | Suite `default` | Suite description |
|---|---|---|---|
| `durationMinutes` | 30 | (no `default` keyword) | Minimum duration of a free time slot in minutes (default 30); suggested slots are exactly this length. |
| `preferences.pageSize` | 5 | (no `default` keyword) | Maximum number of time slots to return (default 5, max 50). |

### output (SuggestTimeResponse): 6 differences

| Path | Aspect | GA page | Suite wire schema |
|---|---|---|---|
| `timeSlots[].startTime` | deprecated | true | false |
| `timeSlots[].endTime` | deprecated | true | false |
| `timeSlots[].durationMinutes` | deprecated | true | false |
| `timeSlots[].start` | field | present | absent |
| `timeSlots[].end` | field | present | absent |
| `omittedAttendees` | field | present | absent |

Total difference rows: 64
