import type { tasks_v1 } from '@googleapis/tasks';
import type { z } from 'zod';
import { forGoogle } from '../../lib/optionality.js';
import type { TaskFilter } from '../entities/TaskFilter.js';

type Window =
  | { property: 'SCHEDULED_TIME'; startDate: string | null; endDate: string | null }
  | {
      property: 'COMPLETED_TIME';
      startDate: string | null;
      endDate: string | null;
      timeZone: string;
    };

/**
 * A list_tasks request with every default resolved. Two requests that mean the
 * same thing produce the same query, so its JSON is what a continuation binds to.
 */
export type TaskQuery = {
  /** The list as requested (`~default` kept verbatim); null reads every list. */
  taskListId: string | null;
  state: 'UNCOMPLETED' | 'COMPLETED' | 'ALL';
  includeDeleted: boolean;
  window: Window | null;
  pageSize: number;
};

const HOUR = 3_600_000;

function dayFormat(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

/** The calendar day (YYYY-MM-DD) an instant falls on in a time zone. */
function localDay(instant: string, timeZone: string): string {
  const parts = dayFormat(timeZone).formatToParts(new Date(instant));
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/**
 * Resolve a filter and page size into a query: UNCOMPLETED by default,
 * COMPLETED by default under a COMPLETED_TIME window (which refuses
 * UNCOMPLETED), deleted tasks excluded, and UTC day boundaries unless a zone
 * is named. A SCHEDULED_TIME window ignores the zone, so it is not kept.
 */
export function taskQuery(filter: z.infer<typeof TaskFilter> = {}, pageSize = 100): TaskQuery {
  const { timeFilter } = filter;
  const query = (state: TaskQuery['state'], window: Window | null): TaskQuery => ({
    taskListId: filter.taskListId ?? null,
    state: filter.state ?? state,
    includeDeleted: filter.includeDeleted ?? false,
    window,
    pageSize,
  });
  if (!timeFilter) return query('UNCOMPLETED', null);
  const bounds = { startDate: timeFilter.startDate ?? null, endDate: timeFilter.endDate ?? null };
  if (timeFilter.property === 'SCHEDULED_TIME') {
    return query('UNCOMPLETED', { property: 'SCHEDULED_TIME', ...bounds });
  }
  if (filter.state === 'UNCOMPLETED') {
    throw new Error('state UNCOMPLETED cannot be combined with a COMPLETED_TIME timeFilter.');
  }
  const timeZone = timeFilter.timeZone ?? 'UTC';
  try {
    dayFormat(timeZone);
  } catch {
    throw new Error(`timeFilter.timeZone is not an IANA time zone ID: ${timeZone}`);
  }
  return query('COMPLETED', { property: 'COMPLETED_TIME', ...bounds, timeZone });
}

/**
 * The tasks.list parameters that fetch every candidate for a query. Assigned
 * tasks are always requested; completed tasks need showHidden too, because
 * first-party clients hide what they complete. The date bounds are a superset,
 * not the filter: the reference does not say whether REST bounds are
 * inclusive, and a local day can start up to 14 hours before and end up to 12
 * hours after its UTC day, so the window opens 15 hours before the first UTC
 * day and closes 12 hours after the last one. Every matching instant is then
 * strictly inside both bounds, and `matchesTaskQuery` decides exactly.
 * https://developers.google.com/workspace/tasks/reference/rest/v1/tasks/list
 */
export function taskPageParams(query: TaskQuery) {
  const closed = query.state !== 'UNCOMPLETED';
  const { property, startDate, endDate } = query.window ?? {};
  const from = startDate ? new Date(Date.parse(startDate) - 15 * HOUR).toISOString() : undefined;
  const to = endDate ? new Date(Date.parse(endDate) + 36 * HOUR).toISOString() : undefined;
  return forGoogle({
    maxResults: 100,
    showAssigned: true,
    showCompleted: closed,
    showHidden: closed,
    showDeleted: query.includeDeleted,
    ...(property === 'COMPLETED_TIME'
      ? { completedMin: from, completedMax: to }
      : { dueMin: from, dueMax: to }),
  });
}

/**
 * Whether a REST task satisfies a query exactly: its state, its deletion, and
 * its day inside the inclusive window. A task without the windowed date never
 * matches. Scheduled days are date-only in REST; completion instants are
 * placed on a day in the query's time zone.
 */
export function matchesTaskQuery(query: TaskQuery, task: tasks_v1.Schema$Task): boolean {
  const completed = task.status === 'completed';
  if (query.state !== 'ALL' && completed !== (query.state === 'COMPLETED')) return false;
  if (task.deleted === true && !query.includeDeleted) return false;
  const { window } = query;
  if (window === null) return true;
  const instant = window.property === 'COMPLETED_TIME' ? task.completed : task.due;
  if (!instant) return false;
  const day =
    window.property === 'COMPLETED_TIME'
      ? localDay(instant, window.timeZone)
      : instant.slice(0, 10);
  return (
    (window.startDate === null || day >= window.startDate) &&
    (window.endDate === null || day <= window.endDate)
  );
}
