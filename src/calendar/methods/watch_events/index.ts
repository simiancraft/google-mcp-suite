import { calendarOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * Opens a notification channel on a calendar's events. The caller operates
 * the HTTPS receiver; this suite never receives or relays a notification
 * (issue #20), so the operation is the REST call and nothing more.
 *
 * Destructive under the rubric's standing-side-effect cluster (the
 * `create_filter` and `add_acl_rule` precedents), though it removes nothing:
 * once opened, the channel keeps reporting this calendar's activity to the
 * address until it expires or stop_channel ends it.
 *
 * Open-world because that address is an external party: Google POSTs to
 * whatever HTTPS endpoint the caller names, and each POST discloses that the
 * calendar changed, the resource URI, and the token.
 *
 * Not idempotent, on the creates precedent: the call opens a new channel, and
 * what a repeat does (Google documents the channel ID as unique within the
 * project) is not something this surface should silently replay.
 */
export const watch_events = calendarOperation({
  description:
    "Open a notification channel that makes Google POST to the caller's public HTTPS address when events on a calendar change. The caller operates that receiver; this server neither receives nor relays notifications. Each POST has no body: match its X-Goog-Channel-ID and X-Goog-Channel-Token headers to the channelId and token sent here, then read what changed with list_event_changes, keeping the sync token as the caller's own checkpoint. Channels are not renewed automatically; before the returned expiration, open a replacement with a new channelId. Keep the returned id and resourceId to end delivery with stop_channel.",
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  source: 'https://developers.google.com/workspace/calendar/api/v3/reference/events/watch',
  schema,
  handler,
});
