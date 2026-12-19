import { expect, it, mock } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { handler } from './handler.js';
import { schema } from './schema.js';

it('label_message modifies the message and returns an empty response', async () => {
  const modify = mock(async (_params: gmail_v1.Params$Resource$Users$Messages$Modify) => ({
    data: { id: 'M1', labelIds: ['INBOX', 'UNREAD', 'IMPORTANT'] },
  }));
  const gmail = { users: { messages: { modify } } } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, { messageId: 'M1', labelIds: ['IMPORTANT'] });
  expect(modify.mock.calls).toEqual([
    [{ userId: 'me', id: 'M1', requestBody: { addLabelIds: ['IMPORTANT'] } }],
  ]);
  expect(result).toStrictEqual({});
  expect(schema.output.parse(result)).toStrictEqual({});
});

it('propagates a failed messages.modify request', async () => {
  const error = new Error('modify failed');
  const modify = async () => {
    throw error;
  };
  const gmail = { users: { messages: { modify } } } as unknown as gmail_v1.Gmail;
  await expect(handler(gmail, { messageId: 'M1', labelIds: ['IMPORTANT'] })).rejects.toBe(error);
});
