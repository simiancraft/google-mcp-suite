import { expect, it } from 'bun:test';
import type { chat_v1 } from '@googleapis/chat';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Call = [method: string, params: unknown];
type Behavior = {
  space?: (name: string) => chat_v1.Schema$SpaceReadState;
  list?: (parent: string, filter: string) => chat_v1.Schema$ListMessagesResponse;
  thread?: (name: string) => chat_v1.Schema$ThreadReadState;
};

const newest = (createTime: string) => ({ messages: [{ createTime }] });

function stub({ space, list, thread }: Behavior = {}) {
  const calls: Call[] = [];
  const chat = {
    users: {
      spaces: {
        updateSpaceReadState: async (params: { name: string }) => {
          calls.push(['updateSpaceReadState', params]);
          return { data: space?.(params.name) ?? {} };
        },
        threads: {
          updateThreadReadState: async (params: { name: string }) => {
            calls.push(['updateThreadReadState', params]);
            return { data: thread?.(params.name) ?? {} };
          },
        },
      },
    },
    spaces: {
      messages: {
        list: async (params: { parent: string; filter: string }) => {
          calls.push(['list', params]);
          return { data: list?.(params.parent, params.filter) ?? newest('2026-03-04T05:06:07Z') };
        },
      },
    },
  } as unknown as chat_v1.Chat;
  return { chat, calls };
}

const spacePatch = (space: string): Call => [
  'updateSpaceReadState',
  {
    name: `users/me/${space}/spaceReadState`,
    updateMask: 'last_read_time',
    requestBody: { lastReadTime: '9999-12-31T23:59:59Z' },
  },
];
const threadList = (thread: string): Call => [
  'list',
  {
    parent: thread.slice(0, thread.indexOf('/threads/')),
    filter: `thread.name = ${thread}`,
    orderBy: 'create_time DESC',
    pageSize: 1,
  },
];
const threadPatch = (thread: string, lastReadTime: string): Call => [
  'updateThreadReadState',
  {
    name: `users/me/${thread}/threadReadState`,
    updateMask: 'last_read_time',
    requestBody: { lastReadTime },
  },
];

const none = { failedConversationReadStates: {}, failedThreadReadStates: {} };

it('advances each conversation with one masked write of the latest instant', async () => {
  const { chat, calls } = stub({
    space: (name) => ({ name, lastReadTime: '2026-03-04T05:06:07Z' }),
  });
  const result = await handler(chat, { conversationIds: ['spaces/ABC', 'spaces/DEF-2'] });
  expect(calls).toEqual([spacePatch('spaces/ABC'), spacePatch('spaces/DEF-2')]);
  expect(result).toEqual(none);
  expect(schema.output.parse(result)).toEqual(none);
});

it('marks each thread at the create time of its newest listed message', async () => {
  const times: Record<string, string> = {
    'thread.name = spaces/ABC/threads/T1': '2026-03-04T05:06:07.123456789Z',
    'thread.name = spaces/DEF/threads/T2': '2026-03-04T10:36:07+05:30',
  };
  const { chat, calls } = stub({
    list: (_parent, filter) => ({
      messages: [
        {
          name: 'spaces/X/messages/M',
          text: 'unrelated',
          createTime: times[filter] ?? null,
          lastUpdateTime: '2030-01-01T00:00:00Z',
        },
      ],
      nextPageToken: 'more',
    }),
    thread: (name) => ({ name, lastReadTime: '2026-03-04T05:06:07Z' }),
  });
  const result = await handler(chat, {
    threadIds: ['spaces/ABC/threads/T1', 'spaces/DEF/threads/T2'],
  });
  expect(calls).toEqual([
    threadList('spaces/ABC/threads/T1'),
    threadPatch('spaces/ABC/threads/T1', '2026-03-04T05:06:07.123456789Z'),
    threadList('spaces/DEF/threads/T2'),
    threadPatch('spaces/DEF/threads/T2', '2026-03-04T10:36:07+05:30'),
  ]);
  expect(schema.output.parse(result)).toEqual(none);
});

it('handles conversations before threads, each list in request order', async () => {
  const { chat, calls } = stub();
  const result = await handler(chat, {
    conversationIds: ['spaces/ABC'],
    threadIds: ['spaces/ABC/threads/T1'],
  });
  expect(calls).toEqual([
    spacePatch('spaces/ABC'),
    threadList('spaces/ABC/threads/T1'),
    threadPatch('spaces/ABC/threads/T1', '2026-03-04T05:06:07Z'),
  ]);
  expect(schema.output.parse(result)).toEqual(none);
});

it('reports mixed failures by original index and still processes the rest', async () => {
  const { chat, calls } = stub({
    space: (name) => {
      if (name.includes('DENIED')) throw new Error('The caller does not have permission');
      return {};
    },
    list: (parent) => {
      if (parent === 'spaces/GONE') throw new Error('Requested entity was not found.');
      return newest('2026-03-04T05:06:07Z');
    },
    thread: (name) => {
      if (name.includes('/threads/LOCKED/')) throw new Error('Invalid argument');
      return {};
    },
  });
  const result = await handler(chat, {
    conversationIds: ['spaces/OK1', 'spaces/DENIED', 'spaces/OK2'],
    threadIds: [
      'spaces/GONE/threads/T0',
      'spaces/OK1/threads/T1',
      'spaces/OK1/threads/LOCKED',
      'spaces/OK2/threads/T3',
    ],
  });
  expect(result).toEqual({
    failedConversationReadStates: { 1: 'The caller does not have permission' },
    failedThreadReadStates: { 0: 'Requested entity was not found.', 2: 'Invalid argument' },
  });
  expect(schema.output.parse(result)).toEqual(result);
  expect(calls).toEqual([
    spacePatch('spaces/OK1'),
    spacePatch('spaces/DENIED'),
    spacePatch('spaces/OK2'),
    threadList('spaces/GONE/threads/T0'),
    threadList('spaces/OK1/threads/T1'),
    threadPatch('spaces/OK1/threads/T1', '2026-03-04T05:06:07Z'),
    threadList('spaces/OK1/threads/LOCKED'),
    threadPatch('spaces/OK1/threads/LOCKED', '2026-03-04T05:06:07Z'),
    threadList('spaces/OK2/threads/T3'),
    threadPatch('spaces/OK2/threads/T3', '2026-03-04T05:06:07Z'),
  ]);
});

it('keeps one list succeeding while every item of the other fails', async () => {
  const { chat } = stub({
    space: () => {
      throw new Error('denied');
    },
  });
  const result = await handler(chat, {
    conversationIds: ['spaces/A', 'spaces/B'],
    threadIds: ['spaces/A/threads/T'],
  });
  expect(schema.output.parse(result)).toEqual({
    failedConversationReadStates: { 0: 'denied', 1: 'denied' },
    failedThreadReadStates: {},
  });
});

it('writes nothing for a thread whose newest message is unavailable', async () => {
  const pages: chat_v1.Schema$ListMessagesResponse[] = [
    {},
    { messages: [] },
    { messages: [{}] },
    { messages: [{ name: 'spaces/ABC/messages/M', createTime: null }] },
    { messages: [{ createTime: '' }], nextPageToken: 'more' },
  ];
  for (const page of pages) {
    const { chat, calls } = stub({ list: () => page });
    const result = await handler(chat, {
      conversationIds: ['spaces/ABC'],
      threadIds: ['spaces/ABC/threads/T1'],
    });
    expect(calls).toEqual([spacePatch('spaces/ABC'), threadList('spaces/ABC/threads/T1')]);
    expect(schema.output.parse(result)).toEqual({
      failedConversationReadStates: {},
      failedThreadReadStates: {
        0: 'Google returned no newest message for the thread, so its read boundary is unknown; nothing was written.',
      },
    });
  }
});

it('records a malformed ID against its index without calling Google for it', async () => {
  const { chat, calls } = stub();
  const result = await handler(chat, {
    conversationIds: ['spaces/ABC/threads/T1', 'spaces/ABC', 'users/me/spaces/ABC'],
    threadIds: ['spaces/ABC', 'spaces/ABC/threads/T1', 'spaces/ABC/threads/T OR true'],
  });
  const space = 'conversationId must be a conversation resource name, spaces/{space}.';
  const thread = 'threadId must be a thread resource name, spaces/{space}/threads/{thread}.';
  expect(schema.output.parse(result)).toEqual({
    failedConversationReadStates: { 0: space, 2: space },
    failedThreadReadStates: { 0: thread, 2: thread },
  });
  expect(calls).toEqual([
    spacePatch('spaces/ABC'),
    threadList('spaces/ABC/threads/T1'),
    threadPatch('spaces/ABC/threads/T1', '2026-03-04T05:06:07Z'),
  ]);
});

it('marks a repeated ID each time it is listed', async () => {
  const { chat, calls } = stub();
  const result = await handler(chat, { conversationIds: ['spaces/ABC', 'spaces/ABC'] });
  expect(calls).toEqual([spacePatch('spaces/ABC'), spacePatch('spaces/ABC')]);
  expect(schema.output.parse(result)).toEqual(none);
});

it('refuses a call that names no conversation and no thread', async () => {
  const { chat, calls } = stub();
  for (const args of [
    {},
    { conversationIds: [] },
    { threadIds: [] },
    { conversationIds: [], threadIds: [] },
  ]) {
    await expect(handler(chat, args)).rejects.toThrow(
      'Provide at least one conversationIds or threadIds entry.',
    );
  }
  expect(calls).toEqual([]);
});

it('accepts ten IDs per list and refuses an eleventh, or an unknown key, at the schema', () => {
  const spaces = (count: number) => Array.from({ length: count }, (_, i) => `spaces/S${i}`);
  const threads = (count: number) => spaces(count).map((space) => `${space}/threads/T`);
  expect(
    schema.input.safeParse({ conversationIds: spaces(10), threadIds: threads(10) }).success,
  ).toBe(true);
  expect(schema.input.safeParse({ conversationIds: spaces(11) }).success).toBe(false);
  expect(schema.input.safeParse({ threadIds: threads(11) }).success).toBe(false);
  expect(schema.input.safeParse({ conversationIds: spaces(1), userId: 'users/2' }).success).toBe(
    false,
  );
  expect(schema.input.safeParse({ conversationIds: 'spaces/ABC' }).success).toBe(false);
});

it('processes a full request of ten conversations and ten threads', async () => {
  const conversationIds = Array.from({ length: 10 }, (_, i) => `spaces/S${i}`);
  const threadIds = conversationIds.map((space) => `${space}/threads/T`);
  const { chat, calls } = stub();
  const result = await handler(chat, { conversationIds, threadIds });
  expect(calls).toEqual([
    ...conversationIds.map(spacePatch),
    ...threadIds.flatMap((id) => [threadList(id), threadPatch(id, '2026-03-04T05:06:07Z')]),
  ]);
  expect(schema.output.parse(result)).toEqual(none);
});

it('lets stale credentials reach the server instead of reporting them per item', async () => {
  const stale = Object.assign(new Error('invalid_grant'), {
    response: { data: { error: 'invalid_grant' } },
  });
  const { chat, calls } = stub({
    space: () => {
      throw stale;
    },
  });
  await expect(
    handler(chat, { conversationIds: ['spaces/A', 'spaces/B'], threadIds: ['spaces/A/threads/T'] }),
  ).rejects.toBe(stale);
  expect(calls).toEqual([spacePatch('spaces/A')]);
});
