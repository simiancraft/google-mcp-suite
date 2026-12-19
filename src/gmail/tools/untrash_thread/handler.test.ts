import { expect, it, mock } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { untrash_thread } from './index.js';

const { handler, schema } = untrash_thread;

it('transcribes the untrash_thread contract', () => {
  expect(untrash_thread.source).toBe(
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/untrash_thread',
  );
  expect(untrash_thread.annotations).toEqual({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  });
  expect(Object.keys(schema.input.shape)).toEqual(['threadId']);
  expect(schema.input.safeParse({}).success).toBe(false);
  expect(schema.input.safeParse({ threadId: 1 }).success).toBe(false);
  expect(schema.input.safeParse({ threadId: 'T1', userId: 'other' }).success).toBe(false);
  expect(Object.keys(schema.output.shape)).toEqual([]);
});

it('calls threads.untrash and returns an empty response', async () => {
  const untrash = mock(async (_params: { userId: string; id: string }) => ({
    data: { id: 'T1', messages: [{ id: 'M1' }] },
  }));
  const gmail = { users: { threads: { untrash } } } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, schema.input.parse({ threadId: 'T1' }));
  expect(untrash.mock.calls).toEqual([[{ userId: 'me', id: 'T1' }]]);
  expect(result).toStrictEqual({});
  expect(schema.output.parse(result)).toStrictEqual({});
});
