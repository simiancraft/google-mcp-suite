import { calendarOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * The user's Calendar settings, for example timezone, weekStart, and
 * format24HourTime.
 */
export const list_settings = calendarOperation({
  description:
    "List the user's Calendar settings by page, optionally limited to changes since a syncToken.",
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/calendar/api/v3/reference/settings/list',
  schema,
  handler,
});
