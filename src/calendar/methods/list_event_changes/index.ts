import { calendarOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const list_event_changes = calendarOperation({
  description:
    'List calendar events or resume from a sync token to read changes and cancellations.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/calendar/api/v3/reference/events/list',
  schema,
  handler,
});
