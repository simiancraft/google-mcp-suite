import { expect, it } from 'bun:test';
import type { chat_v1 } from '@googleapis/chat';
import { handler } from './handler.js';
import { schema } from './schema.js';

const conversationId = 'spaces/ABC';
const threadId = 'spaces/ABC/threads/T1';
const name = 'users/me/spaces/ABC/spaceNotificationSetting';

function stub(data: chat_v1.Schema$SpaceNotificationSetting) {
  const calls: unknown[] = [];
  const chat = {
    users: {
      spaces: {
        spaceNotificationSetting: {
          get: async (params: unknown) => {
            calls.push(params);
            return { data };
          },
        },
      },
    },
  } as unknown as chat_v1.Chat;
  return { chat, calls };
}

it("reads the calling user's own setting for the conversation and projects both settings", async () => {
  const { chat, calls } = stub({ name, notificationSetting: 'FOR_YOU', muteSetting: 'UNMUTED' });
  const result = schema.output.parse(await handler(chat, { conversationId }));
  expect(calls).toEqual([{ name }]);
  expect(result).toStrictEqual({ notificationSetting: 'FOR_YOU', muteSetting: 'UNMUTED' });
});

it('projects a partial response without inventing the missing setting or any thread field', async () => {
  for (const [data, expected] of [
    [{ name, notificationSetting: 'ALL' }, { notificationSetting: 'ALL' }],
    [{ name, muteSetting: 'MUTED' }, { muteSetting: 'MUTED' }],
    [{ name }, {}],
    [{}, {}],
  ] as const) {
    const { chat, calls } = stub(data);
    const result = schema.output.parse(await handler(chat, { conversationId }));
    expect(calls).toEqual([{ name }]);
    expect(JSON.parse(JSON.stringify(result))).toStrictEqual(expected);
  }
});

it('refuses a thread lookup without falling back to the conversation', async () => {
  const { chat, calls } = stub({ name, notificationSetting: 'ALL', muteSetting: 'UNMUTED' });
  for (const args of [{ threadId }, { conversationId, threadId }]) {
    await expect(handler(chat, args)).rejects.toThrow('Thread follow state is not supported');
  }
  expect(calls).toEqual([]);
});

it('refuses a missing or malformed conversation before calling Google', async () => {
  const { chat, calls } = stub({ name });
  await expect(handler(chat, {})).rejects.toThrow('conversationId is required');
  await expect(handler(chat, { conversationId: threadId })).rejects.toThrow(
    'conversationId must be a conversation resource name',
  );
  expect(calls).toEqual([]);
});

it('accepts the hosted inputs and no others', () => {
  expect(schema.input.safeParse({}).success).toBe(true);
  expect(schema.input.safeParse({ conversationId, threadId }).success).toBe(true);
  expect(schema.input.safeParse({ conversationId, followState: 'FOLLOWED' }).success).toBe(false);
});

it('propagates a rejection from Google', async () => {
  const chat = {
    users: {
      spaces: {
        spaceNotificationSetting: {
          get: async () => {
            throw new Error('permission denied');
          },
        },
      },
    },
  } as unknown as chat_v1.Chat;
  await expect(handler(chat, { conversationId })).rejects.toThrow('permission denied');
});
