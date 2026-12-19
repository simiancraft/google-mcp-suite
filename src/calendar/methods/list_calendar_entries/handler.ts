import type { calendar_v3 } from '@googleapis/calendar';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { projectCalendarListEntry } from '../../lib/calendar.js';
import type { schema } from './schema.js';

export async function handler(
  calendar: calendar_v3.Calendar,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await calendar.calendarList.list(forGoogle(args));
  return {
    entries: (data.items ?? []).map((entry) => ({
      ...projectCalendarListEntry(entry),
      deleted: entry.deleted ?? undefined,
    })),
    nextPageToken: data.nextPageToken ?? undefined,
    nextSyncToken: data.nextSyncToken ?? undefined,
  };
}
