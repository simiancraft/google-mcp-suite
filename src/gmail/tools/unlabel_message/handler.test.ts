import { expect, it, mock } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { handler } from './handler.js';
import { schema } from './schema.js';

it('unlabel_message modifies the message and returns an empty response', async () => {
  const modify = mock(async (_params: gmail_v1.Params$Resource$Users$Messages$Modify) => ({
    data: { id: 'M1', labelIds: ['INBOX', 'UNREAD'] },
  }));
  const gmail = { users: { messages: { modify } } } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, { messageId: 'M1', labelIds: ['IMPORTANT'] });
  expect(modify.mock.calls).toEqual([
    [{ userId: 'me', id: 'M1', requestBody: { removeLabelIds: ['IMPORTANT'] } }],
  ]);
  expect(result).toStrictEqual({});
  expect(schema.output.parse(result)).toStrictEqual({});
});
