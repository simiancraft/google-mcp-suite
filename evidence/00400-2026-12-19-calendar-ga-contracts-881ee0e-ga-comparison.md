# Calendar tools against the GA MCP pages, at 881ee0ed14220b5354fff83889fd820323bb963a

Structural comparison of the eight registered tool schemas, as `z.toJSONSchema` emits them for `tools/list`, with the field tables on Google's GA tool pages. It compares field presence, repeated or single, JSON type, required inputs, deprecation flags, enum and listed values, and annotation hints, through every nested message. It does not compare description wording, numeric bounds stated in prose, or behavior.

## Pages

Fetched 2026-12-19T05:29:27Z.

| Tool | Page last updated | sha256 of the extracted schema text (`article_text` in ga-parse.py, from `## Input Schema` to `### Tool Annotations`) |
|---|---|---|
| [get_event](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/get_event) | 2026-11-24 UTC | `749892624fefe5dba45d759874b01dafd94042ea73d8bd12bdba3c731ed33a8b` |
| [delete_event](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/delete_event) | 2026-11-24 UTC | `0f8aa616b23bc3f937a10335c5a304bf86da085850a1e4e2e59a189c58e898d9` |
| [respond_to_event](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/respond_to_event) | 2026-11-24 UTC | `848214ee83d6bed8525cf4addd2160be9e0a98fd1dae16752a7700874ba8af38` |
| [list_calendars](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/list_calendars) | 2026-11-24 UTC | `d947aa22fecb2381fd23cc90e05e6294517e98c3bf7d4568b56c0ea4d79e88a7` |
| [create_event](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/create_event) | 2026-11-27 UTC | `b6ca96534e55e568df6ede456944a099dff87b4c836da3ba25894668ea623c1f` |
| [update_event](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/update_event) | 2026-11-27 UTC | `65dd12b955335d07cec1afc9f4c933a03368c12599f4f391d2e7165917aafc0e` |
| [list_events](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/list_events) | 2026-11-24 UTC | `cc7a3068180d64616dcd8200022b2d67deb4ed383e41edadcc7b479e1e2b6332` |
| [suggest_time](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/suggest_time) | 2026-11-27 UTC | `a8d0ba3d16733fcaa9e8ebf52ff73f1809997ebdef2275153e8120bf79f5f684` |

The Output Schema text is byte-identical on the get_event, delete_event, respond_to_event, create_event, and update_event pages (sha256 `e18b82b635688221d6528c833f1b716be6582340f62bfb2c1da7435ad44f105f` for each).

## Re-run

```sh
for t in get_event delete_event respond_to_event list_calendars create_event update_event list_events suggest_time; do
  curl -sL -o "$t.html" "https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/$t"
done
python3 -I 00400-2026-12-19-calendar-ga-contracts-881ee0e-ga-parse.py get_event.html delete_event.html respond_to_event.html list_calendars.html create_event.html update_event.html list_events.html suggest_time.html > ga-fields.json
# from the repository root at 881ee0ed14220b5354fff83889fd820323bb963a, with compare-ga.ts copied there:
bun compare-ga.ts ga-fields.json
```

`00400-2026-12-19-calendar-ga-contracts-881ee0e-ga-fields.json` is the parser's output for the fetch above, so the last step runs without the network.

## Change from base to head

The same script and the same page inventory, run at `a4f9159131865bd81483e1a229170e843dfed44e` (base) and `881ee0ed14220b5354fff83889fd820323bb963a` (head). Base reports 68 difference rows, head 64; the four that close are the three corrections.

```diff
--- base a4f9159131865bd81483e1a229170e843dfed44e
+++ head 881ee0ed14220b5354fff83889fd820323bb963a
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

# Full report at head

### get_event

Page: https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/get_event

Annotations: equal (readOnlyHint=true, destructiveHint=false, idempotentHint=true, openWorldHint=false)

#### input (GetEventRequest): 0 differences

Defaults the page states, beside what the suite declares for the same input:

| Path | GA default | Suite `default` | Suite description |
|---|---|---|---|
| `calendarId` | primary calendar | (no `default` keyword) | The calendar ID to get the event from. The default is the user's primary calendar. |

#### output (Event): 7 differences

| Path | Aspect | GA page | Suite wire schema |
|---|---|---|---|
| `eventLabelId` | field | absent | present |
| `status` | values (GA types it string and lists them in prose) | confirmed, tentative, cancelled | (free string) |
| `transparency` | deprecated | true | false |
| `visibility` | values (GA types it string and lists them in prose) | default, public, private | (free string) |
| `attendees[].responseStatus` | values (GA types it string and lists them in prose) | needsAction, declined, tentative, accepted | (free string) |
| `conferenceUrl` | deprecated | true | false |
| `eventType` | enum values | EVENT_TYPE_UNSPECIFIED, DEFAULT, OUT_OF_OFFICE, FOCUS_TIME, WORKING_LOCATION, BIRTHDAY, FROM_GMAIL | (free string) |

### delete_event

Page: https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/delete_event

Annotations: equal (readOnlyHint=false, destructiveHint=true, idempotentHint=true, openWorldHint=false)

#### input (DeleteEventRequest): 0 differences

Defaults the page states, beside what the suite declares for the same input:

| Path | GA default | Suite `default` | Suite description |
|---|---|---|---|
| `calendarId` | primary calendar | (no `default` keyword) | The calendar ID of the event to delete. The default is the user's primary calendar. |
| `notificationLevel` | ALL | (no `default` keyword) | Which email notification should be sent for this event update: NONE (also the default when unspecified, no notifications), EXTERNAL_ONLY (attendees outside Google Calendar only), or ALL (all attendees). |

#### output (Event): 7 differences

The same 7 rows as get_event (the shared Event).

### respond_to_event

Page: https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/respond_to_event

Annotations: equal (readOnlyHint=false, destructiveHint=false, idempotentHint=true, openWorldHint=false)

#### input (RespondToEventRequest): 0 differences

Defaults the page states, beside what the suite declares for the same input:

| Path | GA default | Suite `default` | Suite description |
|---|---|---|---|
| `calendarId` | primary calendar | (no `default` keyword) | The calendar ID of the event to respond to. The default is the user's primary calendar. |
| `notificationLevel` | EXTERNAL_ONLY | (no `default` keyword) | Which email notification should be sent for this event update: NONE (also the default when unspecified, no notifications), EXTERNAL_ONLY (attendees outside Google Calendar only), or ALL (all attendees). |

#### output (Event): 7 differences

The same 7 rows as get_event (the shared Event).

### list_calendars

Page: https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/list_calendars

Annotations: equal (readOnlyHint=true, destructiveHint=false, idempotentHint=true, openWorldHint=false)

#### input (ListCalendarsRequest): 0 differences

Defaults the page states, beside what the suite declares for the same input:

| Path | GA default | Suite `default` | Suite description |
|---|---|---|---|
| `pageSize` | 100, max 250 | (no `default` keyword) | Maximum number of entries returned on one result page (default 100, max 250). |

#### output (ListCalendarsResponse): 0 differences

### create_event

Page: https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/create_event

Annotations: equal (readOnlyHint=false, destructiveHint=false, idempotentHint=false, openWorldHint=false)

#### input (CreateEventRequest): 8 differences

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

#### output (Event): 7 differences

The same 7 rows as get_event (the shared Event).

### update_event

Page: https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/update_event

Annotations: equal (readOnlyHint=false, destructiveHint=false, idempotentHint=true, openWorldHint=false)

#### input (UpdateEventRequest): 6 differences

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

#### output (Event): 7 differences

The same 7 rows as get_event (the shared Event).

### list_events

Page: https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/list_events

Annotations: equal (readOnlyHint=true, destructiveHint=false, idempotentHint=true, openWorldHint=false)

#### input (ListEventsRequest): 1 difference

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

#### output (ListEventsResponse): 8 differences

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

### suggest_time

Page: https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/suggest_time

Annotations: equal (readOnlyHint=true, destructiveHint=false, idempotentHint=true, openWorldHint=false)

#### input (SuggestTimeRequest): 0 differences

Defaults the page states, beside what the suite declares for the same input:

| Path | GA default | Suite `default` | Suite description |
|---|---|---|---|
| `durationMinutes` | 30 | (no `default` keyword) | Minimum duration of a free time slot in minutes (default 30); suggested slots are exactly this length. |
| `preferences.pageSize` | 5 | (no `default` keyword) | Maximum number of time slots to return (default 5, max 50). |

#### output (SuggestTimeResponse): 6 differences

| Path | Aspect | GA page | Suite wire schema |
|---|---|---|---|
| `timeSlots[].startTime` | deprecated | true | false |
| `timeSlots[].endTime` | deprecated | true | false |
| `timeSlots[].durationMinutes` | deprecated | true | false |
| `timeSlots[].start` | field | present | absent |
| `timeSlots[].end` | field | present | absent |
| `omittedAttendees` | field | present | absent |

Total difference rows: 64
