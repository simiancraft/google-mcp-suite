import { z } from 'zod';
import { Event } from '../../entities/Event.js';
import { Reminder } from '../../entities/Reminder.js';
import { listRoles } from '../../lib/roles.js';

export const schema = {
  input: z
    .strictObject({
      calendarId: z
        .string()
        .optional()
        .describe("The calendar ID to read. The default is the user's primary calendar."),
      maxResults: z
        .number()
        .int()
        .max(2500)
        .optional()
        .describe('Maximum number of events returned on one result page (default 250, max 2500).'),
      pageToken: z.string().optional().describe('Token specifying which result page to return.'),
      syncToken: z
        .string()
        .optional()
        .describe(
          'The nextSyncToken from the previous final page. Omit updatedMin and leave showDeleted unset or true.',
        ),
      updatedMin: z
        .string()
        .optional()
        .describe(
          'Lower bound on last modification time (RFC3339). Includes events deleted since then.',
        ),
      showDeleted: z
        .boolean()
        .optional()
        .describe(
          'Include deleted events with status "cancelled". Changes since a sync token always include deletions.',
        ),
      singleEvents: z
        .boolean()
        .optional()
        .describe('Expand recurring events into individual instances (default false).'),
    })
    .refine((args) => args.syncToken === undefined || args.updatedMin === undefined, {
      message: 'Omit updatedMin when using syncToken.',
      path: ['updatedMin'],
    })
    .refine((args) => args.syncToken === undefined || args.showDeleted !== false, {
      message: 'Omit showDeleted or set it to true when using syncToken.',
      path: ['showDeleted'],
    }),
  output: z.object({
    summary: z.string().optional().describe('Title of the calendar.'),
    description: z.string().optional().describe('Description of the calendar.'),
    updated: z
      .string()
      .optional()
      .describe('Last modification time of the calendar (as an ISO 8601 timestamp).'),
    timeZone: z.string().optional().describe('The time zone of the calendar.'),
    accessRole: z
      .string()
      .optional()
      .describe(`The user's access role for this calendar. One of: ${listRoles()}.`),
    defaultReminders: z
      .array(Reminder)
      .optional()
      .describe(
        'The default reminders on the calendar, applied to all events that do not override them.',
      ),
    events: z.array(Event).describe('Events on this page, including any cancellations.'),
    nextSyncToken: z
      .string()
      .optional()
      .describe('Token from the final page to use as syncToken on the next read.'),
    nextPageToken: z
      .string()
      .optional()
      .describe('Token used to access the next page of this result.'),
  }),
};
