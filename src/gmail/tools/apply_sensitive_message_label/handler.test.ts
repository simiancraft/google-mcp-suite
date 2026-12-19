import { expect, it, mock } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { apply_sensitive_message_label } from './index.js';

const { handler, schema } = apply_sensitive_message_label;
const target = { messageId: 'M1' };

it('requires a message ID and a published label option', () => {
  expect(schema.input.safeParse(target).success).toBe(false);
  expect(schema.input.safeParse({ labelOption: 'SPAM' }).success).toBe(false);
  expect(schema.input.safeParse({ ...target, labelOption: 'INBOX' }).success).toBe(false);
  expect(Object.keys(schema.output.shape)).toEqual([]);
});

it('trashes one message', async () => {
  const trash = mock(async (_params: unknown) => ({ data: { id: 'M1' } }));
  const gmail = { users: { messages: { trash } } } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, schema.input.parse({ ...target, labelOption: 'TRASH' }));
  expect(trash.mock.calls).toEqual([[{ userId: 'me', id: 'M1' }]]);
  expect(result).toStrictEqual({});
  expect(schema.output.parse(result)).toStrictEqual({});
});

it('adds SPAM to one message', async () => {
  const modify = mock(async (_params: unknown) => ({ data: { id: 'M1' } }));
  const gmail = { users: { messages: { modify } } } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, schema.input.parse({ ...target, labelOption: 'SPAM' }));
  expect(modify.mock.calls).toEqual([
    [{ userId: 'me', id: 'M1', requestBody: { addLabelIds: ['SPAM'] } }],
  ]);
  expect(result).toStrictEqual({});
  expect(schema.output.parse(result)).toStrictEqual({});
});

it('rejects an unspecified option before calling Gmail', async () => {
  const gmail = { users: { messages: {} } } as unknown as gmail_v1.Gmail;
  const args = schema.input.parse({ ...target, labelOption: 'LABEL_OPTION_UNSPECIFIED' });
  await expect(handler(gmail, args)).rejects.toThrow('labelOption must be TRASH or SPAM');
});
