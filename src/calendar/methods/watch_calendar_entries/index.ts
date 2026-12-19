import { calendarOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * Opens a notification channel on the user's calendar list. An account watch:
 * the list belongs to the authorized user, so there is no calendarId. The
 * caller operates the HTTPS receiver; this suite never receives or relays a
 * notification (issue #20).
 *
 * The four filters are the `calendarList.list` filters, sent as query
 * parameters apart from the channel body. The reference page lists no
 * parameters; they come from the discovery document, which accepts them on
 * `calendarList.watch`. The paging and sync parameters it also lists
 * (maxResults, pageToken, syncToken) shape a list response a watch never
 * returns, and are left out as watch_events leaves them out.
 *
 * Annotated as watch_events is, for the same reasons: destructive as a
 * standing side effect, open-world because Google POSTs to an external address
 * the caller names, and not idempotent because each call opens a channel.
 */
export const watch_calendar_entries = calendarOperation({
  description:
    "Open a notification channel that makes Google POST to the caller's public HTTPS address when the user's calendar list changes. The caller operates that receiver; this server neither receives nor relays notifications. Each POST has no body: match its X-Goog-Channel-ID and X-Goog-Channel-Token headers to the channelId and token sent here, then read what changed with list_calendar_entries, keeping the sync token as the caller's own checkpoint. The optional filters are those of list_calendar_entries; Google does not document how they narrow notifications. Channels are not renewed automatically; before the returned expiration, open a replacement with a new channelId. Keep the returned id and resourceId to end delivery with stop_channel.",
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  source: 'https://developers.google.com/workspace/calendar/api/v3/reference/calendarList/watch',
  schema,
  handler,
});
