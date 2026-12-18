import { z } from 'zod';
import { Calendar, WorkingHours } from '../../entities/Calendar.js';

export const schema = {
  input: z.strictObject({
    calendarId: z
      .string()
      .optional()
      .describe("The calendar ID to update. The default is the user's primary calendar."),
    labelProperties: Calendar.shape.labelProperties,
    workingHours: WorkingHours.required({ workingHoursEnabled: true })
      .refine(
        ({ workingHoursEnabled, availableTimes }) =>
          workingHoursEnabled === Boolean(availableTimes?.length),
        {
          message:
            'Supply at least one period when enabled. Omit availableTimes or pass [] when disabled.',
        },
      )
      .optional()
      .describe(
        'Replace the entire working schedule on a primary Google Workspace calendar. Enable with a nonempty availableTimes list, or disable with false and no periods.',
      ),
    summary: z.string().optional().describe('The new title of the calendar.'),
    description: z.string().optional().describe('The new description of the calendar.'),
    location: z
      .string()
      .optional()
      .describe('The new geographic location of the calendar as free-form text.'),
    timeZone: z
      .string()
      .optional()
      .describe('The new time zone of the calendar, as an IANA Time Zone Database name.'),
  }),
  output: Calendar,
};
