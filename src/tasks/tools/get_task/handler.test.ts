import { expect, it } from 'bun:test';
import { type FakeTasksAccount, fakeTasksClient } from '../../../lib/testing/tasks-account.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

const updated = '2026-12-01T00:00:00.000Z';
const fixture = (): FakeTasksAccount => ({
  defaultList: 'list-b',
  lists: {
    'list-b': [
      { id: 'b1', updated, status: 'needsAction', title: 'Open' },
      {
        id: 'b2',
        updated,
        status: 'completed',
        completed: '2026-12-01T23:30:00.000Z',
        hidden: true,
      },
    ],
    'list-a': [
      { id: 'a1', updated, status: 'needsAction', deleted: true },
      { id: 'a2', updated, status: 'needsAction', assignmentInfo: { surfaceType: 'SPACE' } },
    ],
    'list-c': [],
  },
});

const everyRecord = {
  maxResults: 100,
  showAssigned: true,
  showCompleted: true,
  showHidden: true,
  showDeleted: true,
};

it('scans every list with every record visible, then gets the task from its list', async () => {
  const { client, calls } = fakeTasksClient(fixture());
  const result = await handler(client, { taskId: 'b1' });
  expect(schema.output.parse(result)).toEqual({
    id: 'b1',
    lastModified: updated,
    taskListId: 'list-b',
    title: 'Open',
    completed: false,
    deleted: false,
  });
  expect(calls).toEqual([
    ['tasklists.list', { maxResults: 1000 }],
    ['tasks.list', { ...everyRecord, tasklist: 'list-a' }],
    ['tasks.list', { ...everyRecord, tasklist: 'list-b' }],
    ['tasks.list', { ...everyRecord, tasklist: 'list-c' }],
    ['tasks.get', { tasklist: 'list-b', task: 'b1' }],
  ]);
});

it('returns completed, hidden, deleted, and assigned tasks', async () => {
  const { client } = fakeTasksClient(fixture());
  expect(await handler(client, { taskId: 'b2' })).toMatchObject({ id: 'b2', completed: true });
  expect(await handler(client, { taskId: 'a1' })).toMatchObject({ id: 'a1', deleted: true });
  expect(await handler(client, { taskId: 'a2' })).toMatchObject({
    id: 'a2',
    taskListId: 'list-a',
    assignmentInfo: { surfaceType: 'SPACE' },
  });
});

it('follows every REST page of lists and of tasks', async () => {
  const { client, calls } = fakeTasksClient(fixture(), { listsPerPage: 1, tasksPerPage: 1 });
  expect((await handler(client, { taskId: 'a2' })).taskListId).toBe('list-a');
  expect(calls).toEqual([
    ['tasklists.list', { maxResults: 1000 }],
    ['tasklists.list', { maxResults: 1000, pageToken: '1' }],
    ['tasklists.list', { maxResults: 1000, pageToken: '2' }],
    ['tasks.list', { ...everyRecord, tasklist: 'list-a' }],
    ['tasks.list', { ...everyRecord, tasklist: 'list-a', pageToken: '1' }],
    ['tasks.list', { ...everyRecord, tasklist: 'list-b' }],
    ['tasks.list', { ...everyRecord, tasklist: 'list-b', pageToken: '1' }],
    ['tasks.list', { ...everyRecord, tasklist: 'list-c' }],
    ['tasks.get', { tasklist: 'list-a', task: 'a2' }],
  ]);
});

it('finds a moved task in the list that holds it now', async () => {
  const account = fixture();
  const { client } = fakeTasksClient(account);
  expect((await handler(client, { taskId: 'b1' })).taskListId).toBe('list-b');
  account.lists['list-c']?.push(...(account.lists['list-b']?.splice(0, 1) ?? []));
  expect((await handler(client, { taskId: 'b1' })).taskListId).toBe('list-c');
});

it('fails when the task moves away between the scan and the read', async () => {
  const account = fixture();
  const { client } = fakeTasksClient(account, {
    onCall: (method) => {
      if (method === 'tasks.get') account.lists['list-b']?.splice(0, 1);
    },
  });
  await expect(handler(client, { taskId: 'b1' })).rejects.toThrow('Task not found: b1');
});

it('refuses a missing task without reading any task', async () => {
  const { client, calls } = fakeTasksClient(fixture());
  await expect(handler(client, { taskId: 'nope' })).rejects.toThrow(
    'No task has the ID nope in any task list.',
  );
  await expect(
    handler(fakeTasksClient({ defaultList: 'x', lists: {} }).client, { taskId: 'b1' }),
  ).rejects.toThrow('No task has the ID b1 in any task list.');
  expect(calls.some(([method]) => method === 'tasks.get')).toBe(false);
});

it('refuses an ID held by more than one record', async () => {
  const account = fixture();
  account.lists['list-c']?.push({ id: 'b1', updated, status: 'needsAction' });
  const { client, calls } = fakeTasksClient(account);
  await expect(handler(client, { taskId: 'b1' })).rejects.toThrow(
    'Task ID b1 matched 2 records; refusing to guess which one is meant.',
  );
  expect(calls.some(([method]) => method === 'tasks.get')).toBe(false);
});

it('refuses an incomplete scan, even after the task was found', async () => {
  // Calls: 1 lists, 2 list-a, 3 list-b (holds b1), 4 list-c, 5 get.
  for (const failing of [1, 2, 4, 5]) {
    const { client, calls } = fakeTasksClient(fixture(), {
      onCall: (method, call) => {
        if (call === failing) throw new Error(`${method} failed`);
      },
    });
    await expect(handler(client, { taskId: 'b1' })).rejects.toThrow(/ failed$/);
    expect(calls).toHaveLength(failing);
  }
});

it('requires a task ID', () => {
  for (const input of [{}, { taskId: '' }, { taskId: ' ' }, { taskId: 'b1', taskListId: 'x' }])
    expect(schema.input.safeParse(input).success).toBe(false);
  expect(schema.input.safeParse({ taskId: 'b1' }).success).toBe(true);
});
