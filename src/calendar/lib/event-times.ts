import type { calendar_v3 } from '@googleapis/calendar';
import type { Optional } from '../../lib/optionality.js';
import { buildEventDateTime } from './datetime.js';

const dateOnly = /^\d{4}-\d{2}-\d{2}$/;

// Resolve a local start without depending on the host zone. Recheck the offset
// at the resulting instant because a daylight saving transition may intervene.
function instant(value: string, zone?: string | null): number {
  if (dateOnly.test(value) || /(?:Z|[+-]\d\d:\d\d)$/i.test(value)) return Date.parse(value);
  if (!zone) throw new Error('Supply timeZone or a UTC offset for a local start.');
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    timeZoneName: 'longOffset',
  });
  let guess = Date.parse(`${value}Z`);
  for (let i = 0; i < 3; i++) {
    const offset = formatter
      .formatToParts(guess)
      .find((part) => part.type === 'timeZoneName')?.value;
    const next = Date.parse(value + (offset?.slice(3) || 'Z'));
    if (next === guess) return next;
    guess = next;
  }
  throw new Error('Supply an explicit offset for this local time.');
}

// events.patch merges start and end into the stored objects, so a bound that
// names only its own form leaves the other form set, and Google refuses a bound
// that carries both. Null clears the form being left.
function patchEventDateTime(
  args: Parameters<typeof buildEventDateTime>[0],
): calendar_v3.Schema$EventDateTime {
  const bound = buildEventDateTime(args);
  return args.allDay ? { ...bound, dateTime: null } : { ...bound, date: null };
}

export function patchTimes(
  {
    startTime,
    endTime,
    allDay,
    timeZone,
  }: {
    startTime?: Optional<string>;
    endTime?: Optional<string>;
    timeZone?: Optional<string>;
    allDay?: Optional<boolean>;
  },
  current: Optional<calendar_v3.Schema$Event>,
): calendar_v3.Schema$Event {
  if (allDay !== undefined && (startTime === undefined || endTime === undefined)) {
    throw new Error('Setting allDay requires both startTime and endTime.');
  }
  if (startTime === undefined && endTime === undefined) {
    if (timeZone === undefined) return {};
    if (!current?.start || !current.end)
      throw new Error('Cannot change timeZone without event bounds.');
    return { start: { ...current.start, timeZone }, end: { ...current.end, timeZone } };
  }
  const bounds: calendar_v3.Schema$Event = {};
  if (startTime !== undefined) {
    const wholeDays = allDay ?? dateOnly.test(startTime);
    bounds.start = patchEventDateTime({ dateTime: startTime, allDay: wholeDays, timeZone });
    if (endTime === undefined) {
      const start = current?.start;
      const end = current?.end;
      const from = wholeDays ? start?.date : start?.dateTime;
      const to = wholeDays ? end?.date : end?.dateTime;
      if (!from || !to)
        throw new Error(
          'Supply both times to switch between all-day and timed events or when duration is unknown.',
        );
      const duration = instant(to, end?.timeZone) - instant(from, start?.timeZone);
      endTime = new Date(instant(startTime, timeZone) + duration).toISOString();
      allDay = wholeDays;
    }
  }
  if (endTime !== undefined) {
    bounds.end = patchEventDateTime({
      dateTime: endTime,
      allDay: allDay ?? dateOnly.test(endTime),
      timeZone,
    });
  }
  return bounds;
}
