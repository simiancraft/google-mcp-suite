import { expect, it } from 'bun:test';
import { matchesTaskQuery, taskPageParams, taskQuery } from './task-query.js';

const flags = { maxResults: 100, showAssigned: true } as const;

it('defaults to open, undeleted tasks in every list, 100 per page', () => {
  const query = taskQuery();
  expect(query).toEqual({
    taskListId: null,
    state: 'UNCOMPLETED',
    includeDeleted: false,
    window: null,
    pageSize: 100,
  });
  expect(taskPageParams(query)).toEqual({
    ...flags,
    showCompleted: false,
    showHidden: false,
    showDeleted: false,
  });
});

it('requests hidden tasks whenever completed tasks are wanted, and deleted ones on request', () => {
  for (const state of ['COMPLETED', 'ALL'] as const) {
    expect(taskPageParams(taskQuery({ state, includeDeleted: true }, 7))).toEqual({
      ...flags,
      showCompleted: true,
      showHidden: true,
      showDeleted: true,
    });
  }
});

it('defaults a COMPLETED_TIME window to COMPLETED in UTC and refuses UNCOMPLETED', () => {
  const timeFilter = { property: 'COMPLETED_TIME' } as const;
  expect(taskQuery({ timeFilter })).toMatchObject({
    state: 'COMPLETED',
    window: { property: 'COMPLETED_TIME', startDate: null, endDate: null, timeZone: 'UTC' },
  });
  expect(taskQuery({ timeFilter, state: 'ALL' }).state).toBe('ALL');
  expect(() => taskQuery({ timeFilter, state: 'UNCOMPLETED' })).toThrow(
    'state UNCOMPLETED cannot be combined with a COMPLETED_TIME timeFilter.',
  );
  expect(() => taskQuery({ timeFilter: { ...timeFilter, timeZone: 'Mars/Olympus' } })).toThrow(
    'timeFilter.timeZone is not an IANA time zone ID: Mars/Olympus',
  );
});

it('keeps a SCHEDULED_TIME window UNCOMPLETED by default and ignores its time zone', () => {
  const timeFilter = { property: 'SCHEDULED_TIME', startDate: '2026-12-05' } as const;
  const query = taskQuery({ timeFilter: { ...timeFilter, timeZone: 'Mars/Olympus' } });
  expect(query).toEqual(taskQuery({ timeFilter }));
  expect(query).toMatchObject({
    state: 'UNCOMPLETED',
    window: { property: 'SCHEDULED_TIME', startDate: '2026-12-05', endDate: null },
  });
});

it('sends date bounds as a widened superset on the windowed property only', () => {
  const window = { startDate: '2026-12-05', endDate: '2026-12-06' };
  const from = '2026-12-04T09:00:00.000Z';
  const to = '2026-12-07T12:00:00.000Z';
  expect(
    taskPageParams(taskQuery({ timeFilter: { property: 'SCHEDULED_TIME', ...window } })),
  ).toEqual({
    ...flags,
    showCompleted: false,
    showHidden: false,
    showDeleted: false,
    dueMin: from,
    dueMax: to,
  });
  expect(
    taskPageParams(taskQuery({ timeFilter: { property: 'COMPLETED_TIME', ...window } })),
  ).toEqual({
    ...flags,
    showCompleted: true,
    showHidden: true,
    showDeleted: false,
    completedMin: from,
    completedMax: to,
  });
  expect(
    taskPageParams(
      taskQuery({ timeFilter: { property: 'SCHEDULED_TIME', endDate: '2026-12-06' } }),
    ),
  ).toMatchObject({ dueMax: to });
});

it('matches state and deletion exactly, whatever REST sent back', () => {
  const open = { status: 'needsAction' };
  const done = { status: 'completed', completed: '2026-12-02T00:00:00.000Z' };
  const gone = { status: 'needsAction', deleted: true };
  const table = [
    [{}, [true, false, false]],
    [{ state: 'COMPLETED' }, [false, true, false]],
    [{ state: 'ALL' }, [true, true, false]],
    [{ includeDeleted: true }, [true, false, true]],
    [{ state: 'ALL', includeDeleted: true }, [true, true, true]],
  ] as const;
  for (const [filter, expected] of table) {
    const query = taskQuery(filter);
    expect([open, done, gone].map((task) => matchesTaskQuery(query, task))).toEqual([...expected]);
  }
});

it('includes both boundary days of a scheduled window and nothing outside it', () => {
  const query = taskQuery({
    timeFilter: { property: 'SCHEDULED_TIME', startDate: '2026-12-05', endDate: '2026-12-06' },
  });
  const due = (day: string) => ({ status: 'needsAction', due: `${day}T00:00:00.000Z` });
  expect(
    ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'].map((day) =>
      matchesTaskQuery(query, due(day)),
    ),
  ).toEqual([false, true, true, false]);
  expect(matchesTaskQuery(query, { status: 'needsAction' })).toBe(false);
  const open = taskQuery({ timeFilter: { property: 'SCHEDULED_TIME' } });
  expect(matchesTaskQuery(open, due('1999-01-01'))).toBe(true);
  expect(matchesTaskQuery(open, { status: 'needsAction' })).toBe(false);
  const from = taskQuery({ timeFilter: { property: 'SCHEDULED_TIME', startDate: '2026-12-06' } });
  expect(matchesTaskQuery(from, due('2026-12-05'))).toBe(false);
  expect(matchesTaskQuery(from, due('2030-01-01'))).toBe(true);
});

it('places a completion instant on its local day, to the millisecond', () => {
  const done = (completed: string) => ({ status: 'completed', completed });
  const day = (timeZone?: string) =>
    taskQuery({
      timeFilter: {
        property: 'COMPLETED_TIME',
        startDate: '2026-12-01',
        endDate: '2026-12-01',
        ...(timeZone ? { timeZone } : {}),
      },
    });
  // UTC: the day runs from 00:00:00.000 through 23:59:59.999.
  expect(
    [
      '2026-11-30T23:59:59.999Z',
      '2026-12-01T00:00:00.000Z',
      '2026-12-01T23:59:59.999Z',
      '2026-12-02T00:00:00.000Z',
    ].map((instant) => matchesTaskQuery(day(), done(instant))),
  ).toEqual([false, true, true, false]);
  // New York is UTC-5 in December: its day is 05:00Z through 04:59:59.999Z the next day.
  expect(
    [
      '2026-12-01T04:59:59.999Z',
      '2026-12-01T05:00:00.000Z',
      '2026-12-02T04:59:59.999Z',
      '2026-12-02T05:00:00.000Z',
    ].map((instant) => matchesTaskQuery(day('America/New_York'), done(instant))),
  ).toEqual([false, true, true, false]);
  // Kiritimati is UTC+14, the earliest day on Earth: 10:00Z the day before.
  expect(
    ['2026-11-30T09:59:59.999Z', '2026-11-30T10:00:00.000Z', '2026-12-01T10:00:00.000Z'].map(
      (instant) => matchesTaskQuery(day('Pacific/Kiritimati'), done(instant)),
    ),
  ).toEqual([false, true, false]);
  // A completed record with no completion time cannot be placed on a day.
  expect(matchesTaskQuery(day(), { status: 'completed' })).toBe(false);
});

it('follows a daylight-saving change inside the window', () => {
  // 2026-03-08 is 23 hours long in New York: 05:00Z through 03:59:59.999Z.
  const query = taskQuery({
    timeFilter: {
      property: 'COMPLETED_TIME',
      startDate: '2026-03-08',
      endDate: '2026-03-08',
      timeZone: 'America/New_York',
    },
  });
  const done = (completed: string) => ({ status: 'completed', completed });
  expect(
    [
      '2026-03-08T04:59:59.999Z',
      '2026-03-08T05:00:00.000Z',
      '2026-03-09T03:59:59.999Z',
      '2026-03-09T04:00:00.000Z',
    ].map((instant) => matchesTaskQuery(query, done(instant))),
  ).toEqual([false, true, true, false]);
});

it('keeps every local day strictly inside the candidate bounds it sends', () => {
  for (const timeZone of ['Pacific/Kiritimati', 'Etc/GMT+12', 'America/New_York', 'UTC']) {
    const query = taskQuery({
      timeFilter: {
        property: 'COMPLETED_TIME',
        startDate: '2026-12-01',
        endDate: '2026-12-01',
        timeZone,
      },
    });
    const { completedMin, completedMax }: Record<string, unknown> = taskPageParams(query);
    let matched = 0;
    // Each hour, the millisecond before it, and half past it: these zones sit a
    // whole number of hours from UTC, so the samples hit both ends of the day.
    for (let hour = -30; hour <= 60; hour += 1) {
      const onTheHour = Date.UTC(2026, 11, 1, hour);
      for (const at of [onTheHour - 1, onTheHour, onTheHour + 30 * 60_000]) {
        const completed = new Date(at).toISOString();
        if (matchesTaskQuery(query, { status: 'completed', completed })) {
          matched += 1;
          expect(at).toBeGreaterThan(Date.parse(String(completedMin)));
          expect(at).toBeLessThan(Date.parse(String(completedMax)));
        }
      }
    }
    // A 24-hour day holds 24 of each kind of sample.
    expect(matched).toBe(72);
  }
});

it('keeps the first and last millisecond of the earliest and latest days on Earth inside the bounds', () => {
  // Kiritimati is UTC+14 and Etc/GMT+12 is UTC-12: no day starts earlier or ends later.
  const edges = [
    ['Pacific/Kiritimati', '2026-12-10T10:00:00.000Z', '2026-12-11T09:59:59.999Z'],
    ['Etc/GMT+12', '2026-12-11T12:00:00.000Z', '2026-12-12T11:59:59.999Z'],
  ] as const;
  for (const [timeZone, first, last] of edges) {
    const query = taskQuery({
      timeFilter: {
        property: 'COMPLETED_TIME',
        startDate: '2026-12-11',
        endDate: '2026-12-11',
        timeZone,
      },
    });
    const { completedMin, completedMax }: Record<string, unknown> = taskPageParams(query);
    for (const completed of [first, last]) {
      expect(matchesTaskQuery(query, { status: 'completed', completed })).toBe(true);
      expect(Date.parse(completed)).toBeGreaterThan(Date.parse(String(completedMin)));
      expect(Date.parse(completed)).toBeLessThan(Date.parse(String(completedMax)));
    }
  }
});
