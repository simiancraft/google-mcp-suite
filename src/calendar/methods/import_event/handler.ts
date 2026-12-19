import type { calendar_v3 } from '@googleapis/calendar';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { projectEvent } from '../../lib/event.js';
import type { schema } from './schema.js';

export async function handler(
  calendar: calendar_v3.Calendar,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await calendar.events.import({
    calendarId: args.calendarId ?? 'primary',
    requestBody: forGoogle({
      iCalUID: args.iCalUID,
      start: forGoogle(args.start),
      end: forGoogle(args.end),
      summary: args.summary,
    }),
  });
  return projectEvent(data);
}
