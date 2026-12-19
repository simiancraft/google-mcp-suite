import { expect, it } from 'bun:test';
import type { tasks_v1 } from '@googleapis/tasks';
import { handler } from './handler.js';
import { schema } from './schema.js';

function stub(...pages: tasks_v1.Schema$TaskLists[]) {
  const calls: unknown[] = [];
  const client = {
    tasklists: {
      list: async (params: unknown) => {
        calls.push(params);
        const data = pages.shift();
        if (!data) throw new Error('list failed');
        return { data };
      },
    },
  } as unknown as tasks_v1.Tasks;
  return { client, calls };
}
const updated = '2026-12-01T00:00:00Z';
const list = { id: 'abc', title: 'Work', updated, etag: 'ignored' };
const projected = { id: 'abc', title: 'Work', lastModified: updated };

it('defaults to 100 and handles an empty account', async () => {
  const { client, calls } = stub({});
  expect(schema.output.parse(await handler(client, {}))).toEqual({
    taskLists: [],
    hasMoreItems: false,
  });
  expect(calls).toEqual([{ maxResults: 100 }]);
});
it('caps REST requests and follows short pages to exhaustion', async () => {
  const { client, calls } = stub(
    { items: [list], nextPageToken: 'next' },
    { items: [{ ...list, id: 'def' }] },
  );
  expect(schema.output.parse(await handler(client, { pageSize: 1001 }))).toEqual({
    taskLists: [projected, { ...projected, id: 'def' }],
    hasMoreItems: false,
  });
  expect(calls).toEqual([{ maxResults: 1000 }, { maxResults: 1000, pageToken: 'next' }]);
});
it('reports overflow or continuation without fetching past the requested size', async () => {
  for (const page of [{ items: [list, list] }, { items: [list], nextPageToken: 'more' }]) {
    const { client, calls } = stub(page);
    expect(schema.output.parse(await handler(client, { pageSize: 1 }))).toEqual({
      taskLists: [projected],
      hasMoreItems: true,
    });
    expect(calls).toEqual([{ maxResults: 1 }]);
  }
});
it('requires positive integer sizes', () => {
  for (const pageSize of [0, -1, 1.5])
    expect(schema.input.safeParse({ pageSize }).success).toBe(false);
});
it('propagates a later page failure', async () => {
  await expect(handler(stub({ nextPageToken: 'next' }).client, {})).rejects.toThrow('list failed');
});
