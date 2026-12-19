import { expect, it } from 'bun:test';
import type { chat_v1 } from '@googleapis/chat';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Call = [method: string, params: unknown];

const conversationId = 'spaces/ABC';
const threadId = 'spaces/ABC/threads/T-1';
const spaceState = 'users/me/spaces/ABC/spaceReadState';
const threadState = 'users/me/spaces/ABC/threads/T-1/threadReadState';

function stub(current: chat_v1.Schema$SpaceReadState | chat_v1.Schema$ThreadReadState) {
  const calls: Call[] = [];
  const method = (name: string, data: unknown) => async (params: unknown) => {
    calls.push([name, params]);
    return { data };
  };
  const updated = { name: 'users/1/spaces/ABC/updated', lastReadTime: '2000-01-01T00:00:00Z' };
  const chat = {
    users: {
      spaces: {
        getSpaceReadState: method('getSpaceReadState', current),
        updateSpaceReadState: method('updateSpaceReadState', updated),
        threads: {
          getThreadReadState: method('getThreadReadState', current),
          updateThreadReadState: method('updateThreadReadState', updated),
        },
      },
    },
  } as unknown as chat_v1.Chat;
  return { chat, calls };
}

const REFUSED =
  'lastReadTime must be an RFC 3339 timestamp from 0001-01-01T00:00:00Z through 9999-12-31T23:59:59.999999999Z.';

const targets = [
  {
    id: { conversationId },
    name: spaceState,
    get: 'getSpaceReadState',
    update: 'updateSpaceReadState',
  },
  {
    id: { threadId },
    name: threadState,
    get: 'getThreadReadState',
    update: 'updateThreadReadState',
  },
];

it('gets the current state, then writes only an earlier lastReadTime, masked', async () => {
  for (const { id, name, get, update } of targets) {
    const { chat, calls } = stub({ name, lastReadTime: '2026-03-04T05:06:07Z' });
    const lastReadTime = '2026-03-04T05:06:06Z';
    const result = await handler(chat, { ...id, lastReadTime });
    expect(calls).toEqual([
      [get, { name }],
      [update, { name, updateMask: 'last_read_time', requestBody: { lastReadTime } }],
    ]);
    expect(result).toEqual({});
    expect(schema.output.parse(result)).toEqual({});
  }
});

it('writes the requested timestamp verbatim when it is earlier by one nanosecond or by offset', async () => {
  const earlier: [requested: string, current: string][] = [
    ['2026-03-04T05:06:07.000000001Z', '2026-03-04T05:06:07.000000002Z'],
    ['2026-03-04T05:06:06.999999999Z', '2026-03-04T05:06:07Z'],
    // 10:36:06 at +05:30 is 05:06:06Z.
    ['2026-03-04T10:36:06+05:30', '2026-03-04T05:06:07Z'],
    ['2026-03-04T05:06:07Z', '2026-03-03T21:06:08-08:00'],
  ];
  for (const { id, name, get, update } of targets) {
    for (const [lastReadTime, current] of earlier) {
      const { chat, calls } = stub({ lastReadTime: current });
      const result = await handler(chat, { ...id, lastReadTime });
      expect(calls).toEqual([
        [get, { name }],
        [update, { name, updateMask: 'last_read_time', requestBody: { lastReadTime } }],
      ]);
      expect(schema.output.parse(result)).toEqual({});
    }
  }
});

it('succeeds without a write when the request ties the current state or is later', async () => {
  const noops: [requested: string, current: string][] = [
    ['2026-03-04T05:06:07Z', '2026-03-04T05:06:07Z'],
    ['2026-03-04T05:06:07.000000000Z', '2026-03-04T05:06:07Z'],
    ['2026-03-04T05:06:07.123456789Z', '2026-03-04T05:06:07.123456789Z'],
    ['2026-03-04T10:36:07+05:30', '2026-03-04T05:06:07Z'],
    ['2026-03-04T05:06:07Z', '2026-03-03T21:06:07.000-08:00'],
    ['2026-03-04T05:06:07.000000002Z', '2026-03-04T05:06:07.000000001Z'],
    ['2026-03-04T05:06:08Z', '2026-03-04T05:06:07.999999999Z'],
    ['2026-03-04T05:06:07+00:00', '2026-03-04T10:36:06+05:30'],
    ['9999-12-31T23:59:59Z', '2026-03-04T05:06:07Z'],
  ];
  for (const { id, name, get } of targets) {
    for (const [lastReadTime, current] of noops) {
      const { chat, calls } = stub({ name, lastReadTime: current });
      const result = await handler(chat, { ...id, lastReadTime });
      expect(calls).toEqual([[get, { name }]]);
      expect(result).toEqual({});
      expect(schema.output.parse(result)).toEqual({});
    }
  }
});

it('refuses, after the read and with no write, when Google reports no usable timestamp', async () => {
  for (const { id, name, get } of targets) {
    for (const current of [{}, { name }, { lastReadTime: null }, { lastReadTime: 'never' }]) {
      const { chat, calls } = stub(current);
      await expect(handler(chat, { ...id, lastReadTime: '2026-03-04T05:06:07Z' })).rejects.toThrow(
        'nothing was changed',
      );
      expect(calls).toEqual([[get, { name }]]);
    }
  }
});

it('refuses a thread lastReadTime before 1970 before calling Google', async () => {
  const { chat, calls } = stub({ lastReadTime: '2026-03-04T05:06:07Z' });
  for (const lastReadTime of [
    '1969-12-31T23:59:59Z',
    '1969-12-31T23:59:59.999999999Z',
    '1970-01-01T00:00:00+00:01',
    '0001-01-01T00:00:00Z',
  ]) {
    await expect(handler(chat, { threadId, lastReadTime })).rejects.toThrow(
      'before 1970-01-01T00:00:00Z is not supported for a thread',
    );
  }
  expect(calls).toEqual([]);
});

it('accepts the epoch itself for a thread and a time before it for a conversation', async () => {
  const thread = stub({ lastReadTime: '2026-03-04T05:06:07Z' });
  const epoch = '1970-01-01T00:00:00Z';
  expect(await handler(thread.chat, { threadId, lastReadTime: epoch })).toEqual({});
  expect(thread.calls).toEqual([
    ['getThreadReadState', { name: threadState }],
    [
      'updateThreadReadState',
      { name: threadState, updateMask: 'last_read_time', requestBody: { lastReadTime: epoch } },
    ],
  ]);

  const space = stub({ lastReadTime: '2026-03-04T05:06:07Z' });
  const before = '1969-12-31T23:59:59Z';
  expect(await handler(space.chat, { conversationId, lastReadTime: before })).toEqual({});
  expect(space.calls).toEqual([
    ['getSpaceReadState', { name: spaceState }],
    [
      'updateSpaceReadState',
      { name: spaceState, updateMask: 'last_read_time', requestBody: { lastReadTime: before } },
    ],
  ]);
});

it('refuses both targets, neither target, or a malformed one before calling Google', async () => {
  const { chat, calls } = stub({ lastReadTime: '2026-03-04T05:06:07Z' });
  const lastReadTime = '2026-03-04T05:06:06Z';
  const exactlyOne = 'Provide exactly one of conversationId or threadId.';
  await expect(handler(chat, { lastReadTime })).rejects.toThrow(exactlyOne);
  await expect(handler(chat, { lastReadTime, conversationId, threadId })).rejects.toThrow(
    exactlyOne,
  );
  await expect(handler(chat, { lastReadTime, conversationId: threadId })).rejects.toThrow(
    'conversationId must be',
  );
  await expect(handler(chat, { lastReadTime, conversationId: '' })).rejects.toThrow(
    'conversationId must be',
  );
  await expect(handler(chat, { lastReadTime, threadId: conversationId })).rejects.toThrow(
    'threadId must be',
  );
  await expect(
    handler(chat, { lastReadTime, threadId: 'users/me/spaces/ABC/threads/T-1' }),
  ).rejects.toThrow('threadId must be');
  expect(calls).toEqual([]);
});

it('refuses a lastReadTime that is not RFC 3339 before calling Google', async () => {
  const { chat, calls } = stub({ lastReadTime: '2026-03-04T05:06:07Z' });
  for (const lastReadTime of [
    '',
    'yesterday',
    '2026-03-04',
    '2026-03-04T05:06:07',
    '2026-02-30T00:00:00Z',
  ]) {
    for (const { id } of targets) {
      await expect(handler(chat, { ...id, lastReadTime })).rejects.toThrow(REFUSED);
    }
  }
  expect(calls).toEqual([]);
});

it('refuses a lastReadTime outside the Timestamp range before calling Google', async () => {
  const { chat, calls } = stub({ lastReadTime: '2026-03-04T05:06:07Z' });
  for (const lastReadTime of [
    // One hour, then one minute, before 0001-01-01T00:00:00Z.
    '0001-01-01T00:00:00+01:00',
    '0001-01-01T00:00:00+00:01',
    // One hour, then one minute, after 9999-12-31T23:59:59Z.
    '9999-12-31T23:59:59-01:00',
    '9999-12-31T23:59:59.999999999-00:01',
    // Year zero, including one whose offset lands in year 0001.
    '0000-01-01T00:00:00Z',
    '0000-12-31T23:59:59Z',
    '0000-12-31T23:59:59-23:59',
  ]) {
    for (const { id } of targets) {
      await expect(handler(chat, { ...id, lastReadTime })).rejects.toThrow(REFUSED);
    }
  }
  expect(calls).toEqual([]);
});

it('writes the earliest instant of the Timestamp range for a conversation', async () => {
  for (const lastReadTime of ['0001-01-01T00:00:00Z', '0001-01-01T01:00:00+01:00']) {
    const { chat, calls } = stub({ lastReadTime: '2026-03-04T05:06:07Z' });
    const result = await handler(chat, { conversationId, lastReadTime });
    expect(calls).toEqual([
      ['getSpaceReadState', { name: spaceState }],
      [
        'updateSpaceReadState',
        { name: spaceState, updateMask: 'last_read_time', requestBody: { lastReadTime } },
      ],
    ]);
    expect(schema.output.parse(result)).toEqual({});
  }
});

it('reads but does not write at the latest instant of the Timestamp range', async () => {
  for (const { id, name, get } of targets) {
    for (const lastReadTime of [
      '9999-12-31T23:59:59Z',
      '9999-12-31T23:59:59.999999999Z',
      '9999-12-31T22:59:59-01:00',
    ]) {
      const { chat, calls } = stub({ lastReadTime: '2026-03-04T05:06:07Z' });
      const result = await handler(chat, { ...id, lastReadTime });
      expect(calls).toEqual([[get, { name }]]);
      expect(schema.output.parse(result)).toEqual({});
    }
  }
});

it('refuses, after the read and with no write, a current state outside the Timestamp range', async () => {
  for (const { id, name, get } of targets) {
    for (const current of [
      '0001-01-01T00:00:00+01:00',
      '9999-12-31T23:59:59-01:00',
      '0000-01-01T00:00:00Z',
    ]) {
      const { chat, calls } = stub({ name, lastReadTime: current });
      // Earlier than every in-range instant a year-9999 current state could hold.
      await expect(handler(chat, { ...id, lastReadTime: '2026-03-04T05:06:07Z' })).rejects.toThrow(
        'nothing was changed',
      );
      expect(calls).toEqual([[get, { name }]]);
    }
  }
});

it('requires lastReadTime and refuses unknown keys at the schema', () => {
  const lastReadTime = '2026-03-04T05:06:07Z';
  expect(schema.input.safeParse({ conversationId }).success).toBe(false);
  expect(schema.input.safeParse({ threadId }).success).toBe(false);
  expect(schema.input.safeParse({ lastReadTime, conversationId }).success).toBe(true);
  expect(schema.input.safeParse({ lastReadTime, threadId }).success).toBe(true);
  expect(schema.input.safeParse({ lastReadTime, conversationId, userId: 'users/2' }).success).toBe(
    false,
  );
});

it('does not write when the read is rejected, and propagates a write rejection once', async () => {
  for (const { id, get, update } of targets) {
    const calls: string[] = [];
    const chat = (found: boolean) => {
      const read = async () => {
        calls.push(get);
        if (!found) throw new Error('not found');
        return { data: { lastReadTime: '2026-03-04T05:06:07Z' } };
      };
      const write = async () => {
        calls.push(update);
        throw new Error('permission denied');
      };
      return {
        users: {
          spaces: {
            getSpaceReadState: read,
            updateSpaceReadState: write,
            threads: { getThreadReadState: read, updateThreadReadState: write },
          },
        },
      } as unknown as chat_v1.Chat;
    };
    const args = { ...id, lastReadTime: '2026-03-04T05:06:06Z' };
    await expect(handler(chat(false), args)).rejects.toThrow('not found');
    expect(calls).toEqual([get]);
    await expect(handler(chat(true), args)).rejects.toThrow('permission denied');
    expect(calls).toEqual([get, get, update]);
  }
});
