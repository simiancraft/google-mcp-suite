import { z } from 'zod';

const EventLabel = z.strictObject({
  id: z
    .string()
    .optional()
    .describe(
      'Calendar-unique UUID. Omit to generate an ID for a new label. Keep the ID when updating a label.',
    ),
  name: z.string().max(50).optional().describe('Display name of the label.'),
  backgroundColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .describe('Hex background color for events with this label, such as #039be5.'),
});

const AvailableTime = z.strictObject({
  dayOfWeek: z
    .enum(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'])
    .describe('Day of the week for this working period.'),
  periodStart: z.int().describe('Inclusive start in minutes from midnight.'),
  periodEnd: z.int().describe('Exclusive end in minutes from midnight.'),
});

export const WorkingHours = z.strictObject({
  workingHoursEnabled: z.boolean().optional().describe('Whether working hours are enabled.'),
  availableTimes: z.array(AvailableTime).optional().describe('Working periods for the week.'),
});

/**
 * A calendar's own metadata: its title, description, geographic location, and
 * time zone. Distinct from the user's calendar list entry, which layers a
 * per-user view (color, visibility, access role) on top of a calendar.
 *
 * Field docs use `.describe()` so they reach the wire JSON Schema an MCP client
 * reads.
 *
 * @see https://developers.google.com/workspace/calendar/api/concepts/events-calendars
 */
export const Calendar = z.object({
  id: z.string().describe('Identifier of the calendar.'),
  labelProperties: z
    .strictObject({
      eventLabels: z
        .array(EventLabel)
        .max(200)
        .describe(
          'Complete list of event labels. Include existing labels to keep them, or send [] to remove all labels.',
        ),
    })
    .optional()
    .describe(
      'Label definitions for this calendar. Supplying this field replaces the existing definitions.',
    ),
  workingHours: WorkingHours.optional().describe(
    'Working hours, available only on primary calendars of Google Workspace users.',
  ),
  summary: z.string().optional().describe('Title of the calendar.'),
  description: z.string().optional().describe('Description of the calendar.'),
  location: z
    .string()
    .optional()
    .describe('Geographic location of the calendar as free-form text.'),
  timeZone: z
    .string()
    .optional()
    .describe('The time zone of the calendar, as an IANA Time Zone Database name.'),
});

export type Calendar = z.infer<typeof Calendar>;
