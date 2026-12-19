import { expect, it } from 'bun:test';
import type { tasks_v1 } from '@googleapis/tasks';
import { handler } from './handler.js';
import { schema } from './schema.js';

it('create_task_list sends only the title in the body and returns the actual REST ID', async () => {
  const calls: unknown[] = [];
  const updated = '2026-12-01T00:00:00Z';
  const client = {
    tasklists: {
      insert: async (params: unknown) => {
        calls.push(params);
        return { data: { id: 'abc', title: 'Work', updated, etag: 'ignored' } };
      },
    },
  } as unknown as tasks_v1.Tasks;
  const result = await handler(client, { title: 'Work' });
  expect(calls).toEqual([{ requestBody: { title: 'Work' } }]);
  expect(schema.output.parse(result)).toEqual({ id: 'abc', title: 'Work', lastModified: updated });
});

it('create_task_list validates required inputs and counts UTF-16 code units', () => {
  const limit = '📋'.repeat(512);
  for (const title of [undefined, '', '   ', limit + 'a'])
    expect(schema.input.safeParse({ title }).success).toBe(false);
  expect(schema.input.safeParse({ title: limit }).success).toBe(true);
});

it('create_task_list propagates upstream failures', async () => {
  const client = {
    tasklists: {
      insert: async () => {
        throw new Error('write failed');
      },
    },
  } as unknown as tasks_v1.Tasks;
  await expect(handler(client, { title: 'Work' })).rejects.toThrow('write failed');
});
