import { expect, it } from 'bun:test';
import type { chat_v1 } from '@googleapis/chat';
import { MuteSetting, NotificationSetting } from '../../entities/SpaceNotificationSetting.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

const conversationId = 'spaces/ABC';
const threadId = 'spaces/ABC/threads/T1';
const name = 'users/me/spaces/ABC/spaceNotificationSetting';

function stub(data: chat_v1.Schema$SpaceNotificationSetting = {}) {
  const calls: unknown[] = [];
  const chat = {
    users: {
      spaces: {
        spaceNotificationSetting: {
          patch: async (params: unknown) => {
            calls.push(params);
            return { data };
          },
        },
      },
    },
  } as unknown as chat_v1.Chat;
  return { chat, calls };
}

it('patches only the frequency and leaves the mute state out of the mask and the body', async () => {
  for (const notificationSetting of NotificationSetting.options) {
    const { chat, calls } = stub({ name, notificationSetting, muteSetting: 'MUTED' });
    const result = schema.output.parse(
      await handler(chat, { conversationId, notificationSetting }),
    );
    expect(calls).toEqual([
      { name, updateMask: 'notification_setting', requestBody: { notificationSetting } },
    ]);
    // The mute state Google returns is the one already in place: untouched, and still projected.
    expect(result).toStrictEqual({ notificationSetting, muteSetting: 'MUTED' });
  }
});

it('patches only the mute state and leaves the frequency out of the mask and the body', async () => {
  for (const muteSetting of MuteSetting.options) {
    const { chat, calls } = stub({ name, notificationSetting: 'OFF', muteSetting });
    const result = schema.output.parse(await handler(chat, { conversationId, muteSetting }));
    expect(calls).toEqual([{ name, updateMask: 'mute_setting', requestBody: { muteSetting } }]);
    expect(result).toStrictEqual({ notificationSetting: 'OFF', muteSetting });
  }
});

it('patches both settings together in one call', async () => {
  const { chat, calls } = stub({ name, notificationSetting: 'ALL', muteSetting: 'UNMUTED' });
  const result = schema.output.parse(
    await handler(chat, { conversationId, notificationSetting: 'ALL', muteSetting: 'UNMUTED' }),
  );
  expect(calls).toEqual([
    {
      name,
      updateMask: 'notification_setting,mute_setting',
      requestBody: { notificationSetting: 'ALL', muteSetting: 'UNMUTED' },
    },
  ]);
  expect(result).toStrictEqual({ notificationSetting: 'ALL', muteSetting: 'UNMUTED' });
});

it('projects a partial response without inventing a setting or a thread field', async () => {
  const { chat } = stub();
  const result = schema.output.parse(await handler(chat, { conversationId, muteSetting: 'MUTED' }));
  expect(JSON.parse(JSON.stringify(result))).toStrictEqual({});
});

it('refuses an update that sets nothing', async () => {
  const { chat, calls } = stub();
  await expect(handler(chat, { conversationId })).rejects.toThrow(
    'Provide at least one of notificationSetting or muteSetting.',
  );
  expect(calls).toEqual([]);
});

it('refuses a thread follow write without changing anything', async () => {
  const { chat, calls } = stub();
  for (const args of [
    { threadId, followState: 'FOLLOWED' },
    { conversationId, threadId, followState: 'NOT_FOLLOWED' },
    { conversationId, threadId },
    { conversationId, followState: 'FOLLOWED' },
  ] as const) {
    await expect(handler(chat, args)).rejects.toThrow('Thread follow state is not supported');
  }
  expect(calls).toEqual([]);
});

it('refuses conversation settings mixed with thread inputs without changing anything', async () => {
  const { chat, calls } = stub();
  for (const args of [
    { conversationId, muteSetting: 'MUTED', threadId },
    { conversationId, notificationSetting: 'OFF', followState: 'FOLLOWED' },
    {
      conversationId,
      notificationSetting: 'OFF',
      muteSetting: 'MUTED',
      threadId,
      followState: 'FOLLOWED',
    },
  ] as const) {
    await expect(handler(chat, args)).rejects.toThrow('never both');
  }
  expect(calls).toEqual([]);
});

it('refuses a missing or malformed conversation before calling Google', async () => {
  const { chat, calls } = stub();
  await expect(handler(chat, { muteSetting: 'MUTED' })).rejects.toThrow(
    'conversationId is required',
  );
  await expect(handler(chat, { conversationId: threadId, muteSetting: 'MUTED' })).rejects.toThrow(
    'conversationId must be a conversation resource name',
  );
  expect(calls).toEqual([]);
});

it('refuses the unspecified values and unknown keys at the schema', () => {
  const parses = (args: unknown) => schema.input.safeParse(args).success;
  expect(parses({ conversationId, notificationSetting: 'FOR_YOU', muteSetting: 'MUTED' })).toBe(
    true,
  );
  expect(parses({ threadId, followState: 'NOT_FOLLOWED' })).toBe(true);
  expect(parses({ conversationId, notificationSetting: 'NOTIFICATION_SETTING_UNSPECIFIED' })).toBe(
    false,
  );
  expect(parses({ conversationId, muteSetting: 'MUTE_SETTING_UNSPECIFIED' })).toBe(false);
  expect(parses({ threadId, followState: 'FOLLOW_STATE_UNSPECIFIED' })).toBe(false);
  expect(parses({ conversationId, muteSetting: 'MUTED', name })).toBe(false);
});

it('propagates a rejection from Google, such as FOR_YOU in a direct message, after one attempt', async () => {
  const calls: unknown[] = [];
  const chat = {
    users: {
      spaces: {
        spaceNotificationSetting: {
          patch: async (params: unknown) => {
            calls.push(params);
            throw new Error('INVALID_ARGUMENT');
          },
        },
      },
    },
  } as unknown as chat_v1.Chat;
  await expect(handler(chat, { conversationId, notificationSetting: 'FOR_YOU' })).rejects.toThrow(
    'INVALID_ARGUMENT',
  );
  expect(calls).toHaveLength(1);
});
