import { expect, it } from 'bun:test';
import type { tasks_v1 } from '@googleapis/tasks';
import type { z } from 'zod';
import { type FakeTasksAccount, fakeTasksClient } from '../../../lib/testing/tasks-account.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Input = z.infer<typeof schema.input>;

const updated = '2026-12-01T00:00:00.000Z';
const open = (id: string, extra: tasks_v1.Schema$Task = {}) => ({
  id,
  updated,
  status: 'needsAction',
  ...extra,
});
const done = (id: string, completed: string) => ({
  id,
  updated,
  status: 'completed',
  completed,
  hidden: true,
});

/** Lists arrive from REST out of ID order; list-c is empty. */
const fixture = (): FakeTasksAccount => ({
  defaultList: 'list-b',
  lists: {
    'list-b': [
      open('b1'),
      open('b2', { due: '2026-12-06T00:00:00.000Z' }),
      done('b3', '2026-12-01T23:30:00.000Z'),
    ],
    'list-a': [
      open('a1'),
      done('a2', '2026-12-02T03:30:00.000Z'),
      open('a3', { deleted: true }),
      open('a4', { due: '2026-12-05T00:00:00.000Z' }),
      open('a5'),
    ],
    'list-c': [],
  },
});
const otherAccount = (): FakeTasksAccount => ({
  defaultList: 'list-x',
  lists: { 'list-x': [open('x1'), open('x2')] },
});

const ids = (result: z.infer<typeof schema.output>) =>
  schema.output.parse(result).tasks.map((task) => `${task.taskListId}/${task.id}`);

/** Follow nextPageToken to the end, checking that only the last page may be short. */
async function walk(client: tasks_v1.Tasks, input: Input) {
  const pages: string[][] = [];
  let pageToken: string | undefined;
  do {
    const result = await handler(client, { ...input, ...(pageToken ? { pageToken } : {}) });
    pages.push(ids(result));
    pageToken = result.nextPageToken;
    if (pageToken) expect(result.tasks).toHaveLength(input.pageSize ?? 100);
  } while (pageToken);
  return pages;
}

const openFlags = {
  maxResults: 100,
  showAssigned: true,
  showCompleted: false,
  showHidden: false,
  showDeleted: false,
};
const everyFlag = { ...openFlags, showCompleted: true, showHidden: true };

it('reads open tasks from every list in ID order by default', async () => {
  const { client, calls } = fakeTasksClient(fixture());
  const result = await handler(client, {});
  expect(ids(result)).toEqual(['list-a/a1', 'list-a/a4', 'list-a/a5', 'list-b/b1', 'list-b/b2']);
  expect(result).toEqual({
    tasks: [
      { id: 'a1', lastModified: updated, taskListId: 'list-a', completed: false, deleted: false },
      {
        id: 'a4',
        lastModified: updated,
        taskListId: 'list-a',
        completed: false,
        deleted: false,
        scheduledDate: '2026-12-05',
      },
      { id: 'a5', lastModified: updated, taskListId: 'list-a', completed: false, deleted: false },
      { id: 'b1', lastModified: updated, taskListId: 'list-b', completed: false, deleted: false },
      {
        id: 'b2',
        lastModified: updated,
        taskListId: 'list-b',
        completed: false,
        deleted: false,
        scheduledDate: '2026-12-06',
      },
    ],
  });
  expect(calls).toEqual([
    ['tasklists.list', { maxResults: 1000 }],
    ['tasks.list', { ...openFlags, tasklist: 'list-a' }],
    ['tasks.list', { ...openFlags, tasklist: 'list-b' }],
    ['tasks.list', { ...openFlags, tasklist: 'list-c' }],
  ]);
});

it('selects by state and deletion, asking REST for hidden completions', async () => {
  const cases: [Input['filter'], string[], object][] = [
    [{ state: 'COMPLETED' }, ['list-a/a2', 'list-b/b3'], everyFlag],
    [
      { state: 'ALL' },
      ['list-a/a1', 'list-a/a2', 'list-a/a4', 'list-a/a5', 'list-b/b1', 'list-b/b2', 'list-b/b3'],
      everyFlag,
    ],
    [
      { includeDeleted: true },
      ['list-a/a1', 'list-a/a3', 'list-a/a4', 'list-a/a5', 'list-b/b1', 'list-b/b2'],
      { ...openFlags, showDeleted: true },
    ],
  ];
  for (const [filter, expected, flags] of cases) {
    const { client, calls } = fakeTasksClient(fixture());
    const result = await handler(client, { filter });
    expect(ids(result)).toEqual(expected);
    expect(calls[1]).toEqual(['tasks.list', { ...flags, tasklist: 'list-a' }]);
  }
  const { client } = fakeTasksClient(fixture());
  const { tasks } = await handler(client, { filter: { includeDeleted: true } });
  expect(tasks.find((task) => task.id === 'a3')?.deleted).toBe(true);
});

it('reads one list by ID without enumerating lists', async () => {
  const { client, calls } = fakeTasksClient(fixture());
  const result = await handler(client, { filter: { taskListId: 'list-b' } });
  expect(ids(result)).toEqual(['list-b/b1', 'list-b/b2']);
  expect(calls).toEqual([['tasks.list', { ...openFlags, tasklist: 'list-b' }]]);
});

it('resolves the default list to its actual REST ID', async () => {
  for (const taskListId of ['~default', '@default']) {
    const { client, calls } = fakeTasksClient(fixture());
    const result = await handler(client, { filter: { taskListId } });
    expect(ids(result)).toEqual(['list-b/b1', 'list-b/b2']);
    expect(calls).toEqual([
      ['tasklists.get', { tasklist: '@default' }],
      ['tasks.list', { ...openFlags, tasklist: 'list-b' }],
    ]);
  }
});

it('includes both boundary days of a scheduled window', async () => {
  const window = { property: 'SCHEDULED_TIME', startDate: '2026-12-05' } as const;
  const { client, calls } = fakeTasksClient(fixture());
  expect(
    ids(await handler(client, { filter: { timeFilter: { ...window, endDate: '2026-12-06' } } })),
  ).toEqual(['list-a/a4', 'list-b/b2']);
  expect(calls[1]).toEqual([
    'tasks.list',
    {
      ...openFlags,
      tasklist: 'list-a',
      dueMin: '2026-12-04T09:00:00.000Z',
      dueMax: '2026-12-07T12:00:00.000Z',
    },
  ]);
  // b2 is due the day after: inside the widened REST bounds, outside the window.
  expect(
    ids(await handler(client, { filter: { timeFilter: { ...window, endDate: '2026-12-05' } } })),
  ).toEqual(['list-a/a4']);
});

it('places completions on local days and defaults that window to COMPLETED', async () => {
  const window = { property: 'COMPLETED_TIME', startDate: '2026-12-01', endDate: '2026-12-01' };
  const { client, calls } = fakeTasksClient(fixture());
  // a2 was completed at 03:30Z on the 2nd: the 2nd in UTC, the 1st in New York.
  expect(ids(await handler(client, { filter: { timeFilter: { ...window } as never } }))).toEqual([
    'list-b/b3',
  ]);
  expect(calls[1]).toEqual([
    'tasks.list',
    {
      ...everyFlag,
      tasklist: 'list-a',
      completedMin: '2026-11-30T09:00:00.000Z',
      completedMax: '2026-12-02T12:00:00.000Z',
    },
  ]);
  const newYork = { ...window, timeZone: 'America/New_York' } as never;
  expect(ids(await handler(client, { filter: { timeFilter: newYork } }))).toEqual([
    'list-a/a2',
    'list-b/b3',
  ]);
  expect(ids(await handler(client, { filter: { timeFilter: newYork, state: 'ALL' } }))).toEqual([
    'list-a/a2',
    'list-b/b3',
  ]);
});

it('refuses impossible and unsupported filters before any upstream call', async () => {
  const { client, calls } = fakeTasksClient(fixture());
  const timeFilter = { property: 'COMPLETED_TIME' } as const;
  await expect(handler(client, { filter: { timeFilter, state: 'UNCOMPLETED' } })).rejects.toThrow(
    'state UNCOMPLETED cannot be combined with a COMPLETED_TIME timeFilter.',
  );
  await expect(
    handler(client, { filter: { timeFilter: { ...timeFilter, timeZone: 'Nowhere/Land' } } }),
  ).rejects.toThrow('timeFilter.timeZone is not an IANA time zone ID: Nowhere/Land');
  expect(calls).toEqual([]);
  const rejected = [
    { filter: { starred: true } },
    { filter: { starred: false } },
    { filter: { state: 'STATE_UNSPECIFIED' } },
    { filter: { taskListId: ' ' } },
    { filter: { timeFilter: {} } },
    { filter: { timeFilter: { property: 'PROPERTY_UNSPECIFIED' } } },
    { filter: { timeFilter: { property: 'SCHEDULED_TIME', startDate: '2026-02-30' } } },
    { filter: { timeFilter: { property: 'SCHEDULED_TIME', endDate: '12/05/2026' } } },
    { filter: { timeFilter: { property: 'SCHEDULED_TIME', starred: true } } },
    { pageSize: 0 },
    { pageSize: 101 },
    { pageSize: 1.5 },
    { pageToken: '' },
    { taskListId: 'list-a' },
  ];
  for (const input of rejected) expect(schema.input.safeParse(input).success).toBe(false);
  expect(schema.input.safeParse({ pageSize: 1 }).success).toBe(true);
  expect(schema.input.safeParse({ pageSize: 100 }).success).toBe(true);
});

it('pages a fixed fixture without skips or duplicates at every page boundary', async () => {
  const filters: Input['filter'][] = [
    undefined,
    { state: 'ALL', includeDeleted: true },
    { state: 'COMPLETED' },
    { taskListId: 'list-a', state: 'ALL' },
    { taskListId: '~default' },
  ];
  for (const filter of filters) {
    const whole = ids(await handler(fakeTasksClient(fixture()).client, { filter }));
    expect(whole.length).toBeGreaterThan(1);
    for (const tasksPerPage of [1, 2, 3, 100]) {
      for (const listsPerPage of [1, 1000]) {
        for (let pageSize = 1; pageSize <= whole.length + 1; pageSize += 1) {
          const { client } = fakeTasksClient(fixture(), { tasksPerPage, listsPerPage });
          const pages = await walk(client, { filter, pageSize });
          expect(pages.flat()).toEqual(whole);
        }
      }
    }
  }
});

it('follows REST pages of lists and of tasks, sending each page token back', async () => {
  const { client, calls } = fakeTasksClient(fixture(), { tasksPerPage: 2, listsPerPage: 2 });
  const first = await handler(client, { pageSize: 2 });
  expect(ids(first)).toEqual(['list-a/a1', 'list-a/a4']);
  expect(calls).toEqual([
    ['tasklists.list', { maxResults: 1000 }],
    ['tasklists.list', { maxResults: 1000, pageToken: '2' }],
    ['tasks.list', { ...openFlags, tasklist: 'list-a' }],
    ['tasks.list', { ...openFlags, tasklist: 'list-a', pageToken: '2' }],
  ]);
  calls.length = 0;
  const second = await handler(client, { pageSize: 2, pageToken: String(first.nextPageToken) });
  expect(ids(second)).toEqual(['list-a/a5', 'list-b/b1']);
  expect(calls.slice(2)).toEqual([
    ['tasks.list', { ...openFlags, tasklist: 'list-a', pageToken: '4' }],
    ['tasks.list', { ...openFlags, tasklist: 'list-b' }],
  ]);
  calls.length = 0;
  const third = await handler(client, { pageSize: 2, pageToken: String(second.nextPageToken) });
  expect(ids(third)).toEqual(['list-b/b2']);
  expect(third.nextPageToken).toBeUndefined();
  // The continuation re-reads the REST page it stopped inside, then moves on.
  expect(calls.slice(2)).toEqual([
    ['tasks.list', { ...openFlags, tasklist: 'list-b' }],
    ['tasks.list', { ...openFlags, tasklist: 'list-b', pageToken: '2' }],
    ['tasks.list', { ...openFlags, tasklist: 'list-c' }],
  ]);
});

it('returns an empty page for empty lists and accounts', async () => {
  const empty = { tasks: [] };
  expect(await handler(fakeTasksClient({ defaultList: 'x', lists: {} }).client, {})).toEqual(empty);
  const { client } = fakeTasksClient(fixture());
  expect(await handler(client, { filter: { taskListId: 'list-c' } })).toEqual(empty);
  // A page that fills exactly at the end of a list continues into the next, here empty, list.
  const last = await handler(client, { filter: { taskListId: 'list-a' }, pageSize: 3 });
  expect(last.nextPageToken).toBeUndefined();
  const full = await handler(client, { pageSize: 5 });
  expect(full.tasks).toHaveLength(5);
  expect(await handler(client, { pageSize: 5, pageToken: String(full.nextPageToken) })).toEqual(
    empty,
  );
});

it('refuses a continuation under a changed filter or page size, before any upstream call', async () => {
  const { client, calls } = fakeTasksClient(fixture());
  const { nextPageToken } = await handler(client, { pageSize: 2 });
  const pageToken = String(nextPageToken);
  calls.length = 0;
  const changed: Input[] = [
    { pageSize: 3, pageToken },
    { pageToken },
    { pageSize: 2, pageToken, filter: { state: 'ALL' } },
    { pageSize: 2, pageToken, filter: { includeDeleted: true } },
    { pageSize: 2, pageToken, filter: { taskListId: 'list-a' } },
    { pageSize: 2, pageToken, filter: { timeFilter: { property: 'SCHEDULED_TIME' } } },
  ];
  for (const input of changed) {
    await expect(handler(client, input)).rejects.toThrow(
      'pageToken was issued for a different filter or pageSize.',
    );
  }
  for (const forged of ['2', 'bm9wZQ', 'not a token']) {
    await expect(handler(client, { pageSize: 2, pageToken: forged })).rejects.toThrow(
      'pageToken is not a nextPageToken from list_tasks.',
    );
  }
  expect(calls).toEqual([]);
  // The same request spelled with its defaults is the same request.
  const same = { pageSize: 2, pageToken, filter: { state: 'UNCOMPLETED' } } as const;
  expect(ids(await handler(client, same))).toEqual(['list-a/a5', 'list-b/b1']);
});

it('refuses a continuation from another account', async () => {
  const mine = fakeTasksClient(fixture());
  const theirs = fakeTasksClient(otherAccount());
  // Every list: the token's list is not among the other account's lists.
  const all = await handler(mine.client, { pageSize: 1 });
  await expect(
    handler(theirs.client, { pageSize: 1, pageToken: String(all.nextPageToken) }),
  ).rejects.toThrow('pageToken points at a task list this account does not have.');
  // The default list: each account's default resolves to its own ID.
  const byDefault = { pageSize: 1, filter: { taskListId: '~default' } };
  const fromDefault = await handler(mine.client, byDefault);
  await expect(
    handler(theirs.client, { ...byDefault, pageToken: String(fromDefault.nextPageToken) }),
  ).rejects.toThrow('pageToken points at a task list this account does not have.');
  expect(theirs.calls.map(([method]) => method)).toEqual(['tasklists.list', 'tasklists.get']);
  // A named list: Google itself refuses a list the account does not own.
  const byId = { pageSize: 1, filter: { taskListId: 'list-a' } };
  const fromId = await handler(mine.client, byId);
  await expect(
    handler(theirs.client, { ...byId, pageToken: String(fromId.nextPageToken) }),
  ).rejects.toThrow('Task list not found: list-a');
});

it('refuses to resume when the tasks before the resume point changed', async () => {
  const account = fixture();
  const { client } = fakeTasksClient(account);
  const input = { pageSize: 1, filter: { taskListId: 'list-a' } };
  const first = await handler(client, input);
  expect(ids(first)).toEqual(['list-a/a1']);
  // a1 is completed between the two calls, so it no longer precedes the resume point.
  account.lists['list-a']?.splice(0, 1, done('a1', updated));
  await expect(
    handler(client, { ...input, pageToken: String(first.nextPageToken) }),
  ).rejects.toThrow('Tasks changed since pageToken was issued.');
  // A list deleted between calls is indistinguishable from another account's list.
  const all = await handler(client, { pageSize: 3 });
  expect(ids(all).at(-1)).toBe('list-b/b1');
  delete account.lists['list-b'];
  await expect(
    handler(client, { pageSize: 3, pageToken: String(all.nextPageToken) }),
  ).rejects.toThrow('pageToken points at a task list this account does not have.');
});

it('fails whole when any upstream read fails, returning no partial page', async () => {
  for (const [failing, options] of [
    [1, {}],
    [2, { listsPerPage: 1 }],
    [3, {}],
    [4, { tasksPerPage: 1 }],
  ] as const) {
    const { client } = fakeTasksClient(fixture(), {
      ...options,
      onCall: (method, call) => {
        if (call === failing) throw new Error(`${method} failed`);
      },
    });
    await expect(handler(client, {})).rejects.toThrow(/^(tasklists|tasks)\.list failed$/);
  }
  const { client } = fakeTasksClient(fixture(), {
    onCall: (method) => {
      if (method === 'tasklists.get') throw new Error('default list failed');
    },
  });
  await expect(handler(client, { filter: { taskListId: '~default' } })).rejects.toThrow(
    'default list failed',
  );
});

it('refuses records Google returned incomplete', async () => {
  const noListId = fakeTasksClient(fixture());
  noListId.client.tasklists.list = (async () => ({ data: { items: [{ title: 'x' }] } })) as never;
  await expect(handler(noListId.client, {})).rejects.toThrow(
    'Google returned a task list without an ID.',
  );
  const noDefault = fakeTasksClient(fixture());
  noDefault.client.tasklists.get = (async () => ({ data: {} })) as never;
  await expect(handler(noDefault.client, { filter: { taskListId: '~default' } })).rejects.toThrow(
    'Google returned a task list without an ID.',
  );
  const account = fixture();
  account.lists['list-a']?.push({ status: 'needsAction', updated });
  await expect(handler(fakeTasksClient(account).client, {})).rejects.toThrow();
});
