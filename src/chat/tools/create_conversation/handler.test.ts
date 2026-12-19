import { expect, it } from 'bun:test';
import type { chat_v1 } from '@googleapis/chat';
import { handler } from './handler.js';
import { create_conversation } from './index.js';
import { schema } from './schema.js';

const sam = 'sam@example.org';
const kim = 'kim@example.org';
const member = (email: string) => ({ member: { name: `users/${email}`, type: 'HUMAN' } });
const status = (code: number, message: string) =>
  Object.assign(new Error(message), { status: code });
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

const DM_SETUP = {
  requestBody: {
    space: { spaceType: 'DIRECT_MESSAGE', singleUserBotDm: false },
    memberships: [member(sam)],
  },
};
const GROUP_SETUP = {
  requestBody: { space: { spaceType: 'GROUP_CHAT' }, memberships: [member(sam), member(kim)] },
};
const GROUP_FIND = {
  users: [`users/${sam}`, `users/${kim}`],
  spaceView: 'SPACE_VIEW_EXPANDED',
  pageSize: 30,
};
const historyPatch = (name: string, spaceHistoryState: string) => ({
  name,
  updateMask: 'space_history_state',
  requestBody: { spaceHistoryState },
});

const group = (id: string, people: number, spaceHistoryState = 'HISTORY_ON') => ({
  name: `spaces/${id}`,
  spaceType: 'GROUP_CHAT',
  spaceHistoryState,
  lastActiveTime: '2026-12-01T10:00:00Z',
  membershipCount: { joinedDirectHumanUserCount: people },
});
const directMessage = (spaceHistoryState?: string): chat_v1.Schema$Space => ({
  name: 'spaces/DM1',
  spaceType: 'DIRECT_MESSAGE',
  lastActiveTime: '2026-12-02T08:00:00Z',
  ...(spaceHistoryState === undefined ? {} : { spaceHistoryState }),
});

/**
 * A Chat client that answers from a script and records every call in order.
 * Every method the handler could reach for is present, so a test that expects
 * no write proves it by the recorded calls alone.
 */
function stub(
  script: {
    directMessage?: chat_v1.Schema$Space | Error;
    groupChats?: (chat_v1.Schema$FindGroupChatsResponse | Error)[];
    setup?: chat_v1.Schema$Space | Error;
    patch?: Error;
  } = {},
) {
  const calls: [string, unknown][] = [];
  const groupPages = [...(script.groupChats ?? [])];
  const record = (method: string) => async (params: unknown) => {
    calls.push([method, params]);
    return { data: {} };
  };
  const chat = {
    spaces: {
      findDirectMessage: async (params: unknown) => {
        calls.push(['spaces.findDirectMessage', params]);
        if (script.directMessage instanceof Error) throw script.directMessage;
        return { data: script.directMessage ?? {} };
      },
      findGroupChats: async (params: unknown) => {
        calls.push(['spaces.findGroupChats', params]);
        const page = groupPages.shift() ?? {};
        if (page instanceof Error) throw page;
        return { data: page };
      },
      setup: async (params: unknown) => {
        calls.push(['spaces.setup', params]);
        if (script.setup instanceof Error) throw script.setup;
        return { data: script.setup ?? {} };
      },
      patch: async (params: unknown) => {
        calls.push(['spaces.patch', params]);
        if (script.patch) throw script.patch;
        // The handler projects what setup returned; the patch reply is not read.
        return { data: { name: 'spaces/IGNORED' } };
      },
      create: record('spaces.create'),
      list: record('spaces.list'),
      search: record('spaces.search'),
      members: { list: record('spaces.members.list'), create: record('spaces.members.create') },
    },
  } as unknown as chat_v1.Chat;
  return { chat, calls };
}

it('sets up a named space with its description, external access, and unique members', async () => {
  const { chat, calls } = stub({
    setup: {
      name: 'spaces/AAA',
      displayName: 'Launch',
      spaceType: 'SPACE',
      lastActiveTime: '2026-12-01T10:00:00Z',
      // Fields the Conversation contract does not publish are left behind.
      externalUserAllowed: true,
      spaceHistoryState: 'HISTORY_ON',
    },
  });
  const result = await handler(chat, {
    displayName: 'Launch',
    description: 'Q4 plans',
    externalUserAllowed: true,
    members: [sam, 'Kim@Example.org', 'SAM@example.org'],
  });
  expect(calls).toEqual([
    [
      'spaces.setup',
      {
        requestBody: {
          space: {
            spaceType: 'SPACE',
            displayName: 'Launch',
            spaceDetails: { description: 'Q4 plans' },
            externalUserAllowed: true,
          },
          memberships: [member(sam), member(kim)],
        },
      },
    ],
  ]);
  expect(schema.output.parse(result)).toStrictEqual({
    conversationId: 'spaces/AAA',
    displayName: 'Launch',
    conversationType: 'NAMED_SPACE',
    lastActiveTimestamp: '2026-12-01T10:00:00Z',
  });
});

it('sets up a named space from a display name alone, omitting external access unless true', async () => {
  for (const externalUserAllowed of [undefined, false]) {
    const { chat, calls } = stub({ setup: { name: 'spaces/AAA', spaceType: 'SPACE' } });
    const result = await handler(chat, { displayName: 'Launch', externalUserAllowed });
    expect(calls).toEqual([
      ['spaces.setup', { requestBody: { space: { spaceType: 'SPACE', displayName: 'Launch' } } }],
    ]);
    expect(plain(schema.output.parse(result))).toEqual({
      conversationId: 'spaces/AAA',
      conversationType: 'NAMED_SPACE',
    });
  }
});

it('never looks for an existing named space, so each call sets one up', async () => {
  const { chat, calls } = stub({ setup: { name: 'spaces/AAA' } });
  await handler(chat, { displayName: 'Launch', members: [sam, kim] });
  await handler(chat, { displayName: 'Launch', members: [sam, kim] });
  expect(calls.map(([method]) => method)).toEqual(['spaces.setup', 'spaces.setup']);
});

it('sets the history of a new named space with a history-only patch, after setup', async () => {
  for (const [historyOn, state] of [
    [true, 'HISTORY_ON'],
    [false, 'HISTORY_OFF'],
  ] as const) {
    const { chat, calls } = stub({
      setup: { name: 'spaces/AAA', displayName: 'Launch', spaceType: 'SPACE' },
    });
    const result = await handler(chat, { displayName: 'Launch', historyOn });
    expect(calls).toEqual([
      ['spaces.setup', { requestBody: { space: { spaceType: 'SPACE', displayName: 'Launch' } } }],
      ['spaces.patch', historyPatch('spaces/AAA', state)],
    ]);
    expect(plain(schema.output.parse(result))).toEqual({
      conversationId: 'spaces/AAA',
      displayName: 'Launch',
      conversationType: 'NAMED_SPACE',
    });
  }
});

it('sets up a direct message without looking first, since setup returns an existing one', async () => {
  const { chat, calls } = stub({ setup: directMessage('HISTORY_OFF') });
  const result = await handler(chat, { members: ['Sam@Example.org'] });
  expect(calls).toEqual([['spaces.setup', DM_SETUP]]);
  expect(plain(schema.output.parse(result))).toEqual({
    conversationId: 'spaces/DM1',
    conversationType: 'DIRECT_MESSAGE',
    lastActiveTimestamp: '2026-12-02T08:00:00Z',
  });
});

it('returns an existing direct message that already has the history asked for, writing nothing', async () => {
  for (const [historyOn, state] of [
    [true, 'HISTORY_ON'],
    [false, 'HISTORY_OFF'],
  ] as const) {
    const { chat, calls } = stub({ directMessage: directMessage(state) });
    const result = await handler(chat, { members: [sam], historyOn });
    expect(calls).toEqual([['spaces.findDirectMessage', { name: `users/${sam}` }]]);
    expect(plain(schema.output.parse(result))).toEqual({
      conversationId: 'spaces/DM1',
      conversationType: 'DIRECT_MESSAGE',
      lastActiveTimestamp: '2026-12-02T08:00:00Z',
    });
  }
});

it('fails with FAILED_PRECONDITION on an existing direct message with another history, writing nothing', async () => {
  for (const [historyOn, existing] of [
    [true, 'HISTORY_OFF'],
    [false, 'HISTORY_ON'],
    [true, undefined],
  ] as const) {
    const { chat, calls } = stub({ directMessage: directMessage(existing) });
    await expect(handler(chat, { members: [sam], historyOn })).rejects.toThrow(
      'FAILED_PRECONDITION: the existing conversation spaces/DM1 reports',
    );
    expect(calls).toEqual([['spaces.findDirectMessage', { name: `users/${sam}` }]]);
  }
});

it('sets up a direct message Google reports missing, then sets its history', async () => {
  const { chat, calls } = stub({
    directMessage: status(404, 'Requested entity was not found.'),
    setup: directMessage(),
  });
  const result = await handler(chat, { members: [sam], historyOn: false });
  expect(calls).toEqual([
    ['spaces.findDirectMessage', { name: `users/${sam}` }],
    ['spaces.setup', DM_SETUP],
    ['spaces.patch', historyPatch('spaces/DM1', 'HISTORY_OFF')],
  ]);
  expect(plain(schema.output.parse(result))).toEqual({
    conversationId: 'spaces/DM1',
    conversationType: 'DIRECT_MESSAGE',
    lastActiveTimestamp: '2026-12-02T08:00:00Z',
  });
});

it('creates nothing when the direct message lookup is refused', async () => {
  const { chat, calls } = stub({ directMessage: status(403, 'Insufficient scopes.') });
  await expect(handler(chat, { members: [sam], historyOn: true })).rejects.toThrow(
    'Insufficient scopes.',
  );
  expect(calls).toEqual([['spaces.findDirectMessage', { name: `users/${sam}` }]]);
});

it('returns the existing group chat that holds exactly the members', async () => {
  const { chat, calls } = stub({ groupChats: [{ spaces: [group('GGG', 3)] }] });
  const result = await handler(chat, { members: [sam, 'KIM@example.org', sam] });
  expect(calls).toEqual([['spaces.findGroupChats', GROUP_FIND]]);
  expect(plain(schema.output.parse(result))).toEqual({
    conversationId: 'spaces/GGG',
    conversationType: 'GROUP_CHAT',
    lastActiveTimestamp: '2026-12-01T10:00:00Z',
  });
});

it('pages past chats that are missing blocked members until an exact one, then stops', async () => {
  const { chat, calls } = stub({
    groupChats: [
      { spaces: [group('SUB', 2)], nextPageToken: 'g2' },
      { spaces: [group('GGG', 3)], nextPageToken: 'g3' },
    ],
  });
  const result = await handler(chat, { members: [sam, kim] });
  expect(calls).toEqual([
    ['spaces.findGroupChats', GROUP_FIND],
    ['spaces.findGroupChats', { ...GROUP_FIND, pageToken: 'g2' }],
  ]);
  expect(result.conversationId).toBe('spaces/GGG');
});

it('sets up a group chat when every page holds only chats missing members, or none', async () => {
  for (const groupChats of [
    [{ spaces: [group('SUB', 2)], nextPageToken: 'g2' }, { spaces: [group('SUB2', 2)] }],
    [{ nextPageToken: 'g2' }, { spaces: [], nextPageToken: null }],
  ]) {
    const { chat, calls } = stub({ groupChats, setup: group('NEW', 3) });
    const result = await handler(chat, { members: [sam, kim] });
    expect(calls).toEqual([
      ['spaces.findGroupChats', GROUP_FIND],
      ['spaces.findGroupChats', { ...GROUP_FIND, pageToken: 'g2' }],
      ['spaces.setup', GROUP_SETUP],
    ]);
    expect(plain(schema.output.parse(result))).toEqual({
      conversationId: 'spaces/NEW',
      conversationType: 'GROUP_CHAT',
      lastActiveTimestamp: '2026-12-01T10:00:00Z',
    });
  }
});

it('returns an existing group chat that already has the history asked for, writing nothing', async () => {
  const { chat, calls } = stub({ groupChats: [{ spaces: [group('GGG', 3, 'HISTORY_OFF')] }] });
  const result = await handler(chat, { members: [sam, kim], historyOn: false });
  expect(calls).toEqual([['spaces.findGroupChats', GROUP_FIND]]);
  expect(result.conversationId).toBe('spaces/GGG');
});

it('fails with FAILED_PRECONDITION on an existing group chat with another history, writing nothing', async () => {
  const { chat, calls } = stub({ groupChats: [{ spaces: [group('GGG', 3, 'HISTORY_OFF')] }] });
  await expect(handler(chat, { members: [sam, kim], historyOn: true })).rejects.toThrow(
    'FAILED_PRECONDITION: the existing conversation spaces/GGG reports HISTORY_OFF, not the requested HISTORY_ON.',
  );
  expect(calls).toEqual([['spaces.findGroupChats', GROUP_FIND]]);
});

it('sets the history of a group chat it had to set up, never of a chat missing members', async () => {
  const { chat, calls } = stub({
    groupChats: [{ spaces: [group('SUB', 2, 'HISTORY_OFF')] }],
    setup: group('NEW', 3),
  });
  await handler(chat, { members: [sam, kim], historyOn: true });
  expect(calls).toEqual([
    ['spaces.findGroupChats', GROUP_FIND],
    ['spaces.setup', GROUP_SETUP],
    ['spaces.patch', historyPatch('spaces/NEW', 'HISTORY_ON')],
  ]);
});

it('creates nothing when the group chat lookup is refused or cannot be judged', async () => {
  const pages: [chat_v1.Schema$FindGroupChatsResponse | Error, string][] = [
    [status(403, 'Insufficient scopes.'), 'Insufficient scopes.'],
    [{ spaces: [{ name: 'spaces/GGG', spaceType: 'GROUP_CHAT' }] }, 'without its member count'],
  ];
  for (const [page, message] of pages) {
    const { chat, calls } = stub({ groupChats: [page] });
    await expect(handler(chat, { members: [sam, kim] })).rejects.toThrow(message);
    expect(calls).toEqual([['spaces.findGroupChats', GROUP_FIND]]);
  }
});

it('refuses invalid input before any request', async () => {
  for (const [args, message] of [
    [{}, 'Provide displayName, members, or both.'],
    [{ historyOn: true }, 'Provide displayName, members, or both.'],
    [{ members: ['not an email'] }, 'Each members entry must be a single email address.'],
    [{ members: [sam], description: 'Q4 plans' }, 'apply only to a named space'],
    [{ members: [sam, kim], externalUserAllowed: true }, 'apply only to a named space'],
    [{ displayName: 'x'.repeat(129) }, 'displayName allows at most 128 characters.'],
    [
      { displayName: 'Launch', description: 'x'.repeat(4097) },
      'description allows at most 4096 characters.',
    ],
    [
      { members: Array.from({ length: 21 }, (_, i) => `p${i}@example.org`) },
      'members allows at most 20 unique email addresses',
    ],
  ] as const) {
    const { chat, calls } = stub();
    await expect(handler(chat, { ...args, members: args.members?.slice() })).rejects.toThrow(
      message,
    );
    expect(calls).toEqual([]);
  }
});

it('rejects input fields the published schema does not have', () => {
  expect(schema.input.safeParse({ displayName: 'Launch', requestId: 'r1' }).success).toBe(false);
  expect(schema.input.safeParse({ members: sam }).success).toBe(false);
  expect(schema.input.parse({})).toEqual({});
});

it('serves the confirmation and caller-exclusion requirements the server cannot enforce', () => {
  const { members, externalUserAllowed, historyOn } = schema.input.shape;
  expect(externalUserAllowed.description).toContain(
    "Setting this to true always requires the user's confirmation first.",
  );
  expect(historyOn.description).toContain(
    "Setting either value always requires the user's confirmation first.",
  );
  expect(members.description).toContain(
    'Email addresses of the people to add, excluding the caller,',
  );
  expect(create_conversation.description).toContain(
    'Confirm with the user before setting externalUserAllowed to true or giving historyOn.',
  );
});

it('surfaces a history failure after setup, naming the conversation, without a second attempt', async () => {
  const denied = status(403, 'History is fixed by the organization.');
  const { chat, calls } = stub({
    setup: { name: 'spaces/AAA', spaceType: 'SPACE' },
    patch: denied,
  });
  const failure = await handler(chat, { displayName: 'Launch', historyOn: true }).then(
    () => undefined,
    (error: Error) => error,
  );
  expect(failure?.message).toBe(
    'Setting message history to HISTORY_ON failed after the conversation spaces/AAA was set up. It exists with its default history; do not create it again. Google said: History is fixed by the organization.',
  );
  expect(failure?.cause).toBe(denied);
  expect(calls.map(([method]) => method)).toEqual(['spaces.setup', 'spaces.patch']);
});

it('leaves history alone when setup returns no resource name to patch', async () => {
  for (const setup of [{}, { name: null, spaceType: 'SPACE' }, { name: '' }]) {
    const { chat, calls } = stub({ setup });
    await expect(handler(chat, { displayName: 'Launch', historyOn: false })).rejects.toThrow(
      'returned no resource name for it, so its message history was left at the default',
    );
    expect(calls.map(([method]) => method)).toEqual(['spaces.setup']);
  }
});

it('surfaces a setup failure without touching history', async () => {
  const { chat, calls } = stub({ setup: status(409, 'ALREADY_EXISTS') });
  await expect(handler(chat, { displayName: 'Launch', historyOn: true })).rejects.toThrow(
    'ALREADY_EXISTS',
  );
  expect(calls.map(([method]) => method)).toEqual(['spaces.setup']);
});

it('projects a setup reply with nothing in it', async () => {
  const { chat } = stub();
  expect(plain(schema.output.parse(await handler(chat, { members: [sam] })))).toEqual({});
});
