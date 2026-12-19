import { calendarOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * Opens a notification channel on a calendar's sharing: its access control
 * rules. The caller operates the HTTPS receiver; this suite never receives
 * or relays a notification (issue #20), so the operation is the REST call
 * and nothing more.
 *
 * Annotated as watch_events is, on the same grounds. Destructive under the
 * rubric's standing-side-effect cluster, though it removes nothing: once
 * opened, the channel keeps reporting that the calendar's sharing changed
 * until it expires or stop_channel ends it. Open-world because Google POSTs
 * to whatever HTTPS endpoint the caller names. Not idempotent, on the
 * creates precedent: each call opens a new channel.
 *
 * A notification is followed by a full list_acl_rules read: the sync token
 * on `acl.list` is deferred (issue #21), so there is no changes-only read to
 * point at, as list_event_changes is for watch_events.
 */
export const watch_acl_rules = calendarOperation({
  description:
    "Open a notification channel that makes Google POST to the caller's public HTTPS address when the access control rules (the sharing) of a calendar change. The caller operates that receiver; this server neither receives nor relays notifications. Each POST has no body: match its X-Goog-Channel-ID and X-Goog-Channel-Token headers to the channelId and token sent here, then read the rules again with list_acl_rules. Channels are not renewed automatically; before the returned expiration, open a replacement with a new channelId. Keep the returned id and resourceId to end delivery with stop_channel.",
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  source: 'https://developers.google.com/workspace/calendar/api/v3/reference/acl/watch',
  schema,
  handler,
});
