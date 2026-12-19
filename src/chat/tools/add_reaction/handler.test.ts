import { expect, it } from 'bun:test';
import type { chat_v1 } from '@googleapis/chat';
import { handler } from './handler.js';
import { schema } from './schema.js';

const messageId = 'spaces/ABC/messages/M-1.M_2';

function stub(create: (params: unknown) => Promise<{ data: chat_v1.Schema$Reaction }>) {
  const calls: unknown[] = [];
  const chat = {
    spaces: {
      messages: {
        reactions: {
          create: async (params: unknown) => {
            calls.push(params);
            return create(params);
          },
        },
      },
    },
  } as unknown as chat_v1.Chat;
  return { chat, calls };
}

it('adds the Unicode emoji to the named message and discards the reaction', async () => {
  const { chat, calls } = stub(async () => ({
    data: {
      name: `${messageId}/reactions/R`,
      emoji: { unicode: '👍' },
      user: { name: 'users/1' },
    },
  }));
  const result = await handler(chat, { messageId, emoji: '👍' });
  expect(calls).toEqual([{ parent: messageId, requestBody: { emoji: { unicode: '👍' } } }]);
  expect(result).toEqual({});
  expect(schema.output.parse(result)).toEqual({});
});

it('rejects anything but one message resource name before reacting', async () => {
  const { chat, calls } = stub(async () => ({ data: {} }));
  for (const id of [
    'M',
    'spaces/ABC',
    'spaces/ABC/threads/T',
    `${messageId}/reactions/R`,
    `${messageId}?x=1`,
    'spaces/-/messages/M N',
  ]) {
    await expect(handler(chat, { messageId: id, emoji: '👍' })).rejects.toThrow('messageId');
  }
  expect(calls).toEqual([]);
});

it('propagates a Google failure after a single attempt', async () => {
  const { chat, calls } = stub(async () => {
    throw new Error('ALREADY_EXISTS');
  });
  await expect(handler(chat, { messageId, emoji: '👍' })).rejects.toThrow('ALREADY_EXISTS');
  expect(calls).toHaveLength(1);
});

it('requires both published inputs and rejects unknown keys', () => {
  expect(schema.input.safeParse({ messageId }).success).toBe(false);
  expect(schema.input.safeParse({ emoji: '👍' }).success).toBe(false);
  expect(schema.input.safeParse({ messageId, emoji: '' }).success).toBe(false);
  expect(schema.input.safeParse({ messageId, emoji: '👍', customEmoji: 'x' }).success).toBe(false);
  expect(schema.input.parse({ messageId, emoji: '👍' })).toEqual({ messageId, emoji: '👍' });
});
