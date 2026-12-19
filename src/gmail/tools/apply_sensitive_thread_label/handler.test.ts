import { expect, it, mock } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { apply_sensitive_thread_label } from './index.js';

const { handler, schema } = apply_sensitive_thread_label;
const target = { threadId: 'T2' };

it('requires a thread ID and a published label option', () => {
  expect(schema.input.safeParse(target).success).toBe(false);
  expect(schema.input.safeParse({ labelOption: 'SPAM' }).success).toBe(false);
  expect(schema.input.safeParse({ ...target, labelOption: 'INBOX' }).success).toBe(false);
  expect(Object.keys(schema.output.shape)).toEqual([]);
});

it('trashes all current messages in one thread', async () => {
  const trash = mock(async (_params: unknown) => ({ data: { id: 'T2' } }));
  const gmail = { users: { threads: { trash } } } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, schema.input.parse({ ...target, labelOption: 'TRASH' }));
  expect(trash.mock.calls).toEqual([[{ userId: 'me', id: 'T2' }]]);
  expect(result).toStrictEqual({});
  expect(schema.output.parse(result)).toStrictEqual({});
});

it('adds SPAM to all current messages in one thread', async () => {
  const modify = mock(async (_params: unknown) => ({ data: { id: 'T2' } }));
  const gmail = { users: { threads: { modify } } } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, schema.input.parse({ ...target, labelOption: 'SPAM' }));
  expect(modify.mock.calls).toEqual([
    [{ userId: 'me', id: 'T2', requestBody: { addLabelIds: ['SPAM'] } }],
  ]);
  expect(result).toStrictEqual({});
  expect(schema.output.parse(result)).toStrictEqual({});
});

it('rejects an unspecified option before calling Gmail', async () => {
  const gmail = { users: { threads: {} } } as unknown as gmail_v1.Gmail;
  const args = schema.input.parse({ ...target, labelOption: 'LABEL_OPTION_UNSPECIFIED' });
  await expect(handler(gmail, args)).rejects.toThrow('labelOption must be TRASH or SPAM');
});
