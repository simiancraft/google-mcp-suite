/**
 * Served in the MCP initialize result; see `ServerOptions.instructions` in
 * src/lib/server.ts. A standalone module so tests can pin the content without
 * booting the server (index.ts's import side effect is `await server()`).
 */
import {
  identityInstructions,
  untrustedContentInstructions,
  vocabularyInstructions,
} from '../lib/instructions.js';

export const instructions =
  identityInstructions('Google account') +
  vocabularyInstructions({
    tools: 'startTime, pageSize, notificationLevel',
    methods: 'timeMin, maxResults, sendUpdates',
  }) +
  untrustedContentInstructions() +
  'Use list_event_changes for resumable event reads. Pass each nextPageToken ' +
  'as pageToken with the same parameters. Save the final nextSyncToken as ' +
  'syncToken for the next read. With syncToken, omit updatedMin and leave ' +
  'showDeleted unset or true. If the token expires (HTTP 410), start a full read. ' +
  'watch_events, watch_calendar_entries, and watch_settings make Google POST ' +
  'to a public HTTPS address that the caller operates whenever events, the ' +
  'calendar list, or settings change; this server never receives or relays ' +
  'those notifications. A notification has no body: match its ' +
  'X-Goog-Channel-ID and X-Goog-Channel-Token headers to the channel, read ' +
  'what changed with list_event_changes, list_calendar_entries, or ' +
  'list_settings, and keep the sync token as your own checkpoint. ' +
  'Channels expire and are not renewed, so open a replacement ' +
  'with a new channelId before the returned expiration, and end a channel ' +
  'with stop_channel using the returned id and resourceId. ' +
  "watch_acl_rules opens the same kind of channel on a calendar's sharing; " +
  'after its notification, read the rules again with list_acl_rules. ' +
  'Event start and end take exactly one of date (all-day) or dateTime ' +
  '(timed). Recurring events require timeZone. Use import_event to save a ' +
  'private copy of a default-type event. Supply its original iCalUID, start, ' +
  'and end. Use the returned Google event ID for later edits. Writes that touch ' +
  'attendees can email guests, controlled by notificationLevel on tools and ' +
  'sendUpdates on methods. suggest_time refuses to answer, rather than ' +
  "proposing slots that may conflict, when any requested calendar's " +
  'free/busy is unreadable. Calendar sharing is a list of access control ' +
  'rules, read with list_acl_rules and get_acl_rule and changed with ' +
  'add_acl_rule, update_acl_rule, patch_acl_rule, and delete_acl_rule. ' +
  'A rule ID derives from its scope, and granting owner lets that scope ' +
  "change the calendar's own sharing. The three writes other than " +
  'delete_acl_rule take sendNotifications, which Google enables by default, ' +
  'so sharing notifications remain enabled unless it is passed as false; ' +
  'access removal never notifies. A scope of type default is the public ' +
  'scope and carries no value, while the other types require one.';
