import { z } from 'zod';
import { Event } from '../../entities/Event.js';
import { NotificationLevel } from '../../entities/NotificationLevel.js';

export const schema = {
  input: z.strictObject({
    eventId: z.string().describe('The ID of the event to respond to.'),
    responseStatus: z
      .enum(['declined', 'tentative', 'accepted'])
      .describe("The user's response status for the event: declined, tentative, or accepted."),
    calendarId: z
      .string()
      .optional()
      .describe(
        "The calendar ID of the event to respond to. The default is the user's primary calendar.",
      ),
    notificationLevel: NotificationLevel.or(z.literal('NOTIFICATION_LEVEL_UNSPECIFIED'))
      .optional()
      .describe(
        'Which email notification should be sent for this event update: NONE (also the default when unspecified, no notifications), EXTERNAL_ONLY (attendees outside Google Calendar only), or ALL (all attendees).',
      ),
    responseComment: z
      .string()
      .optional()
      .describe('An optional comment attached to the response.'),
  }),
  output: Event,
};
