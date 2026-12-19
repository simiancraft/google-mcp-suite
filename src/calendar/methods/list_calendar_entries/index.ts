import { calendarOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const list_calendar_entries = calendarOperation({
  description:
    "List calendar entries with the user's access role, primary status, visibility, colors, and default reminders, paginated, optionally limited to changes since a syncToken.",
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/calendar/api/v3/reference/calendarList/list',
  schema,
  handler,
});
