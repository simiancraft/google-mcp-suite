import { expect, it } from 'bun:test';
import type { tasks_v1 } from '@googleapis/tasks';
import { handler } from './handler.js';
import { schema } from './schema.js';

it('update_task_list sends only the title in the body and returns the actual REST ID', async () => {
  for (const [taskListId, tasklist] of [
    ['abc', 'abc'],
    ['~default', '@default'],
  ] as const) {
    const calls: unknown[] = [];
    const updated = '2026-12-01T00:00:00Z';
    const client = {
      tasklists: {
        patch: async (params: unknown) => {
          calls.push(params);
          return { data: { id: 'abc', title: 'Work', updated, etag: 'ignored' } };
        },
      },
    } as unknown as tasks_v1.Tasks;
    const result = await handler(client, { taskListId, title: 'Work' });
    expect(calls).toEqual([{ tasklist, requestBody: { title: 'Work' } }]);
    expect(schema.output.parse(result)).toEqual({
      id: 'abc',
      title: 'Work',
      lastModified: updated,
    });
  }
});

it('update_task_list validates required inputs and counts UTF-16 code units', () => {
  const limit = '📋'.repeat(512);
  for (const title of [undefined, '', '   ', limit + 'a'])
    expect(schema.input.safeParse({ taskListId: 'abc', title }).success).toBe(false);
  expect(schema.input.safeParse({ taskListId: 'abc', title: limit }).success).toBe(true);
  for (const taskListId of [undefined, '', ' '])
    expect(schema.input.safeParse({ taskListId, title: 'Work' }).success).toBe(false);
});

it('update_task_list propagates upstream failures', async () => {
  const client = {
    tasklists: {
      patch: async () => {
        throw new Error('write failed');
      },
    },
  } as unknown as tasks_v1.Tasks;
  await expect(handler(client, { taskListId: 'abc', title: 'Work' })).rejects.toThrow(
    'write failed',
  );
});
