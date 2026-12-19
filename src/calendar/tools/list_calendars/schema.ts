import { z } from 'zod';
import { Calendar } from '../../entities/Calendar.js';

export const schema = {
  input: z.strictObject({
    pageSize: z
      .number()
      .int()
      .max(250)
      .optional()
      .describe('Maximum number of entries returned on one result page (default 100, max 250).'),
    pageToken: z.string().optional().describe('Token specifying which result page to return.'),
  }),
  output: z.object({
    // The page's CalendarListItem carries these four fields only; the rest of
    // the Calendar entity serves the calendars resource methods.
    calendars: z
      .array(Calendar.pick({ id: true, summary: true, description: true, timeZone: true }))
      .describe("List of calendars on the user's calendar list."),
    nextPageToken: z
      .string()
      .optional()
      .describe('Token used to access the next page of this result.'),
  }),
};
