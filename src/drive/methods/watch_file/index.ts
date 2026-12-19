import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * Opens a notification channel on one file. The caller operates the HTTPS
 * receiver; this suite never receives or relays a notification (issue #40),
 * so the operation is the REST call and nothing more.
 *
 * Destructive, open-world, and not idempotent on the same grounds as
 * watch_changes: the channel is a standing side effect that keeps reporting
 * the file's activity to an external address the caller names until it
 * expires or stop_channel ends it, and each call opens a new channel.
 */
export const watch_file = driveOperation({
  description:
    "Open a notification channel that makes Google POST to the caller's public HTTPS address " +
    'when one file changes. The caller operates that receiver; this server neither receives ' +
    'nor relays notifications. Each POST has no body: match its X-Goog-Channel-ID and ' +
    'X-Goog-Channel-Token headers to the channelId and token sent here; the ' +
    'X-Goog-Resource-State header names the event (sync, add, remove, update, trash, or ' +
    'untrash), and the file itself is read with get_file_metadata. Channels are not renewed ' +
    'automatically: without an expiration the channel lasts one hour, and one day is the ' +
    'maximum; before the returned expiration, open a replacement with a new channelId. Keep ' +
    'the returned id and resourceId to end delivery with stop_channel.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  source: 'https://developers.google.com/workspace/drive/api/reference/rest/v3/files/watch',
  schema,
  handler,
});
