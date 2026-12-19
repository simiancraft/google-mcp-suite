import { calendarOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const update_event = calendarOperation({
  description:
    'Update an event with attendee and attachment deltas. A start alone preserves duration. Use patch_event to replace the guest list or edit recurrence and extendedProperties.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/update_event',
  schema,
  handler,
});
