import { expect, it, mock } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { handler } from './handler.js';
import { schema } from './schema.js';

it('unlabel_thread modifies the thread and returns an empty response', async () => {
  const modify = mock(async (_params: gmail_v1.Params$Resource$Users$Threads$Modify) => ({
    data: { id: 'T1' },
  }));
  const gmail = { users: { threads: { modify } } } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, { threadId: 'T1', labelIds: ['IMPORTANT'] });
  expect(modify.mock.calls).toEqual([
    [{ userId: 'me', id: 'T1', requestBody: { removeLabelIds: ['IMPORTANT'] } }],
  ]);
  expect(result).toStrictEqual({});
  expect(schema.output.parse(result)).toStrictEqual({});
});
