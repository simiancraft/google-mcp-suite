import { z } from 'zod';
import { Event } from '../../entities/Event.js';
import { EventDateTime } from '../../entities/EventDateTime.js';

export const schema = {
  input: z.strictObject({
    calendarId: z
      .string()
      .optional()
      .describe("Target calendar ID. Defaults to the user's primary calendar."),
    iCalUID: z
      .string()
      .min(1)
      .describe(
        'The original RFC 5545 event UID shared across calendars, distinct from the Google event ID.',
      ),
    start: EventDateTime.describe(
      'Inclusive start. Set exactly one of date (all-day) or dateTime (timed).',
    ),
    end: EventDateTime.describe(
      'Exclusive end. Set exactly one of date (all-day) or dateTime (timed).',
    ),
    summary: z.string().optional().describe('Title of the event.'),
  }),
  output: Event,
};
