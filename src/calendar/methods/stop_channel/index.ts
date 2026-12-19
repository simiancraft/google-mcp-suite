import { calendarOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * Ends a notification channel, whichever watch method opened it: one stop
 * serves every watchable resource. Destructive under the rubric's removal
 * cluster (the unsubscribe precedent) and idempotent in effect, since a
 * stopped channel stays stopped.
 *
 * Closed-world, unlike the watch that opened the channel: stopping reaches no
 * external party; it ends the delivery the watch began.
 */
export const stop_channel = calendarOperation({
  description:
    'Stop a notification channel so Google no longer delivers to its address. Pass the id and resourceId returned when the channel was opened as channelId and resourceId. Only the same account, through the same OAuth client, that opened a channel can stop it. Google returns an empty response; the result confirms the two IDs sent.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/calendar/api/v3/reference/channels/stop',
  schema,
  handler,
});
