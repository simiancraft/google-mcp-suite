import { expect, it } from 'bun:test';
import type { chat_v1 } from '@googleapis/chat';
import type { ChatAccount } from '../../lib/account.js';
import type { ChatClient } from '../../operation.js';
import { handler } from './handler.js';
import { create_conversation } from './index.js';
import { schema } from './schema.js';

const me = 'me@example.org';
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
 * A Chat client that answers from a script and records every Chat request in
 * order. Every method the handler could reach for is present, so a test that
 * expects no write proves it by the recorded calls alone. The account is a
 * Workspace one unless the script says otherwise; its reads are counted apart
 * from the requests, and a request made before the first read fails the call.
 */
function stub(
  script: {
    account?: ChatAccount | Error;
    directMessage?: chat_v1.Schema$Space | Error;
    groupChats?: (chat_v1.Schema$FindGroupChatsResponse | Error)[];
    setup?: chat_v1.Schema$Space | Error;
    patch?: Error;
  } = {},
) {
  const calls: [string, unknown][] = [];
  const reads = { account: 0 };
  const groupPages = [...(script.groupChats ?? [])];
  const note = (method: string, params: unknown) => {
    if (reads.account === 0) throw new Error(`${method} was requested before the account was read`);
    calls.push([method, params]);
  };
  const record = (method: string) => async (params: unknown) => {
    note(method, params);
    return { data: {} };
  };
  const chat = {
    account: async () => {
      reads.account += 1;
      if (script.account instanceof Error) throw script.account;
      return script.account ?? { email: me, consumer: false };
    },
    spaces: {
      findDirectMessage: async (params: unknown) => {
        note('spaces.findDirectMessage', params);
        if (script.directMessage instanceof Error) throw script.directMessage;
        return { data: script.directMessage ?? {} };
      },
      findGroupChats: async (params: unknown) => {
        note('spaces.findGroupChats', params);
        const page = groupPages.shift() ?? {};
        if (page instanceof Error) throw page;
        return { data: page };
      },
      setup: async (params: unknown) => {
        note('spaces.setup', params);
        if (script.setup instanceof Error) throw script.setup;
        return { data: script.setup ?? {} };
      },
      patch: async (params: unknown) => {
        note('spaces.patch', params);
        if (script.patch) throw script.patch;
        // The handler projects what setup returned; the patch reply is not read.
        return { data: { name: 'spaces/IGNORED' } };
      },
      create: record('spaces.create'),
      list: record('spaces.list'),
      search: record('spaces.search'),
      members: { list: record('spaces.members.list'), create: record('spaces.members.create') },
    },
  } as unknown as ChatClient;
  return { chat, calls, reads };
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

it('returns a direct message set up after a lookup miss when it reports the history asked for, writing nothing', async () => {
  for (const [historyOn, state] of [
    [true, 'HISTORY_ON'],
    [false, 'HISTORY_OFF'],
  ] as const) {
    const { chat, calls } = stub({
      directMessage: status(404, 'Requested entity was not found.'),
      setup: directMessage(state),
    });
    const result = await handler(chat, { members: [sam], historyOn });
    expect(calls).toEqual([
      ['spaces.findDirectMessage', { name: `users/${sam}` }],
      ['spaces.setup', DM_SETUP],
    ]);
    expect(plain(schema.output.parse(result))).toEqual({
      conversationId: 'spaces/DM1',
      conversationType: 'DIRECT_MESSAGE',
      lastActiveTimestamp: '2026-12-02T08:00:00Z',
    });
  }
});

it('never writes the history of a direct message set up after a lookup miss, since setup may have returned an older one', async () => {
  for (const [historyOn, reported, message] of [
    [false, 'HISTORY_ON', 'reports HISTORY_ON, not the requested HISTORY_OFF'],
    [true, 'HISTORY_OFF', 'reports HISTORY_OFF, not the requested HISTORY_ON'],
    [
      true,
      'HISTORY_STATE_UNSPECIFIED',
      'reports HISTORY_STATE_UNSPECIFIED, not the requested HISTORY_ON',
    ],
    [false, undefined, 'reports no message history state, not the requested HISTORY_OFF'],
    [true, undefined, 'reports no message history state, not the requested HISTORY_ON'],
  ] as const) {
    const { chat, calls } = stub({
      directMessage: status(404, 'Requested entity was not found.'),
      setup: { ...directMessage(reported), name: 'spaces/OLD' },
    });
    const failure = await handler(chat, { members: [sam], historyOn }).then(
      () => undefined,
      (error: Error) => error,
    );
    expect(failure?.message).toStartWith('FAILED_PRECONDITION: the direct message spaces/OLD ');
    expect(failure?.message).toContain(message);
    expect(failure?.message).toContain('this one was not changed');
    expect(calls).toEqual([
      ['spaces.findDirectMessage', { name: `users/${sam}` }],
      ['spaces.setup', DM_SETUP],
    ]);
  }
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

it('refuses invalid input before any request, the account read included', async () => {
  for (const [args, message] of [
    [{}, 'Provide displayName, members, or both.'],
    [{ historyOn: true }, 'Provide displayName, members, or both.'],
    [{ members: [] }, 'Provide displayName, members, or both.'],
    [{ members: ['not an email'] }, 'Each members entry must be a single email address.'],
    [{ members: [sam], description: 'Q4 plans' }, 'apply only to a named space'],
    [{ members: [sam], description: '' }, 'apply only to a named space'],
    [{ members: [sam], externalUserAllowed: false }, 'apply only to a named space'],
    [{ members: [sam, kim], description: '' }, 'apply only to a named space'],
    [{ members: [sam, kim], externalUserAllowed: false }, 'apply only to a named space'],
    [{ members: [sam, kim], externalUserAllowed: true }, 'apply only to a named space'],
    [{ displayName: '' }, 'displayName must hold 1 to 128 characters'],
    [{ displayName: '', members: [sam] }, 'displayName must hold 1 to 128 characters'],
    [{ displayName: '', members: [sam, kim] }, 'displayName must hold 1 to 128 characters'],
    [{ displayName: 'x'.repeat(129) }, 'displayName must hold 1 to 128 characters'],
    [
      { displayName: 'Launch', description: 'x'.repeat(4097) },
      'description allows at most 4096 characters.',
    ],
  ] as const) {
    const { chat, calls, reads } = stub();
    await expect(handler(chat, { ...args, members: args.members?.slice() })).rejects.toThrow(
      message,
    );
    expect(calls).toEqual([]);
    expect(reads.account).toBe(0);
  }
});

it('refuses members that leave nobody or too many once the account is known, before any Chat request', async () => {
  for (const [args, message] of [
    [{ members: [me] }, "members names only the account's own address"],
    [{ members: ['ME@example.org'], historyOn: true }, "members names only the account's own"],
    [
      { members: Array.from({ length: 21 }, (_, i) => `p${i}@example.org`) },
      "members allows at most 20 unique email addresses besides the account's own",
    ],
    [
      { displayName: 'Launch', members: Array.from({ length: 21 }, (_, i) => `p${i}@example.org`) },
      "members allows at most 20 unique email addresses besides the account's own",
    ],
  ] as const) {
    const { chat, calls, reads } = stub();
    await expect(handler(chat, { ...args, members: args.members.slice() })).rejects.toThrow(
      message,
    );
    expect(calls).toEqual([]);
    expect(reads.account).toBe(1);
  }
});

it('creates nothing when the account cannot be read', async () => {
  const unreadable = status(403, 'Mail service not enabled');
  const { chat, calls, reads } = stub({ account: unreadable });
  const failure = await handler(chat, { displayName: 'Launch', members: [sam] }).then(
    () => undefined,
    (error: Error) => error,
  );
  // The original error is passed on untouched, so the server still recognizes stale credentials.
  expect(failure).toBe(unreadable);
  expect(calls).toEqual([]);
  expect(reads.account).toBe(1);
});

it('leaves the account out of the members, so the account and one other person are a direct message', async () => {
  const plainDm = stub({ setup: directMessage('HISTORY_ON') });
  const result = await handler(plainDm.chat, { members: ['Me@Example.org', sam] });
  expect(plainDm.calls).toEqual([['spaces.setup', DM_SETUP]]);
  expect(result.conversationId).toBe('spaces/DM1');

  const withHistory = stub({ directMessage: directMessage('HISTORY_ON') });
  await handler(withHistory.chat, { members: [sam, me], historyOn: true });
  expect(withHistory.calls).toEqual([['spaces.findDirectMessage', { name: `users/${sam}` }]]);
});

it('leaves the account out of a group chat lookup, head count, and setup', async () => {
  // Two other people and the account are three joined people, so a chat of three is exact.
  const reused = stub({ groupChats: [{ spaces: [group('SUB', 2), group('GGG', 3)] }] });
  const found = await handler(reused.chat, { members: [sam, me, kim] });
  expect(reused.calls).toEqual([['spaces.findGroupChats', GROUP_FIND]]);
  expect(found.conversationId).toBe('spaces/GGG');

  const created = stub({ groupChats: [{ spaces: [group('BIG', 4)] }], setup: group('NEW', 3) });
  await handler(created.chat, { members: [me, sam, kim] });
  expect(created.calls).toEqual([
    ['spaces.findGroupChats', GROUP_FIND],
    ['spaces.setup', GROUP_SETUP],
  ]);
});

it('takes a dotted spelling of a Gmail account for the account, so it and one peer are a direct message', async () => {
  const peer = 'peer@example.org';
  const peerSetup = {
    requestBody: {
      space: { spaceType: 'DIRECT_MESSAGE', singleUserBotDm: false },
      memberships: [member(peer)],
    },
  };
  const account = { email: 'first.last@gmail.com', consumer: true };
  for (const self of ['firstlast@gmail.com', 'First.Last@gmail.com', 'firstlast@googlemail.com']) {
    const plainDm = stub({ account, setup: directMessage('HISTORY_ON') });
    const result = await handler(plainDm.chat, { members: [self, peer] });
    // One setup with a single membership, and no group chat lookup.
    expect(plainDm.calls).toEqual([['spaces.setup', peerSetup]]);
    expect(schema.output.parse(result).conversationType).toBe('DIRECT_MESSAGE');

    const withHistory = stub({ account, directMessage: directMessage('HISTORY_ON') });
    await handler(withHistory.chat, { members: [peer, self], historyOn: true });
    expect(withHistory.calls).toEqual([['spaces.findDirectMessage', { name: `users/${peer}` }]]);
  }
});

it('takes two dotted spellings of one Gmail peer for one person, so they are a direct message', async () => {
  const dotted = stub({ setup: directMessage('HISTORY_ON') });
  const result = await handler(dotted.chat, {
    members: ['Sam.Lee@gmail.com', 'samlee@gmail.com', 's.a.m.lee@googlemail.com'],
  });
  // The first spelling given is the one sent, lowercased, with its dots.
  expect(dotted.calls).toEqual([
    [
      'spaces.setup',
      {
        requestBody: {
          space: { spaceType: 'DIRECT_MESSAGE', singleUserBotDm: false },
          memberships: [member('sam.lee@gmail.com')],
        },
      },
    ],
  ]);
  expect(schema.output.parse(result).conversationType).toBe('DIRECT_MESSAGE');

  const withHistory = stub({ directMessage: directMessage('HISTORY_OFF') });
  await handler(withHistory.chat, {
    members: ['samlee@gmail.com', 'sam.lee@gmail.com'],
    historyOn: false,
  });
  expect(withHistory.calls).toEqual([
    ['spaces.findDirectMessage', { name: 'users/samlee@gmail.com' }],
  ]);
});

it('keeps Workspace addresses that differ only by dots as distinct people', async () => {
  const dotted = 'sam.lee@example.org';
  const undotted = 'samlee@example.org';
  const find = {
    users: [`users/${dotted}`, `users/${undotted}`],
    spaceView: 'SPACE_VIEW_EXPANDED',
    pageSize: 30,
  };
  const peers = stub({ groupChats: [{}], setup: group('NEW', 3) });
  await handler(peers.chat, { members: [dotted, undotted] });
  expect(peers.calls).toEqual([
    ['spaces.findGroupChats', find],
    [
      'spaces.setup',
      {
        requestBody: {
          space: { spaceType: 'GROUP_CHAT' },
          memberships: [member(dotted), member(undotted)],
        },
      },
    ],
  ]);

  // A Workspace account is not taken out under a spelling that differs by dots: that is a peer.
  const account = { email: dotted, consumer: false };
  const self = stub({ account, groupChats: [{ spaces: [group('GGG', 3)] }] });
  const found = await handler(self.chat, { members: [undotted, dotted, sam] });
  expect(self.calls).toEqual([
    [
      'spaces.findGroupChats',
      {
        users: [`users/${undotted}`, `users/${sam}`],
        spaceView: 'SPACE_VIEW_EXPANDED',
        pageSize: 30,
      },
    ],
  ]);
  expect(found.conversationId).toBe('spaces/GGG');
});

it('leaves the account out of the initial members of a named space', async () => {
  const { chat, calls } = stub({ setup: { name: 'spaces/AAA', spaceType: 'SPACE' } });
  await handler(chat, { displayName: 'Launch', members: [me, sam] });
  expect(calls).toEqual([
    [
      'spaces.setup',
      {
        requestBody: {
          space: { spaceType: 'SPACE', displayName: 'Launch' },
          memberships: [member(sam)],
        },
      },
    ],
  ]);
});

it('sends external access for a Workspace account and omits it for a consumer account', async () => {
  const setupFor = async (account: ChatAccount) => {
    const { chat, calls } = stub({ account, setup: { name: 'spaces/AAA', spaceType: 'SPACE' } });
    await handler(chat, { displayName: 'Launch', externalUserAllowed: true, members: [sam] });
    return calls;
  };
  expect(await setupFor({ email: 'me@example.org', consumer: false })).toEqual([
    [
      'spaces.setup',
      {
        requestBody: {
          space: { spaceType: 'SPACE', displayName: 'Launch', externalUserAllowed: true },
          memberships: [member(sam)],
        },
      },
    ],
  ]);
  expect(await setupFor({ email: 'me@gmail.com', consumer: true })).toEqual([
    [
      'spaces.setup',
      {
        requestBody: {
          space: { spaceType: 'SPACE', displayName: 'Launch' },
          memberships: [member(sam)],
        },
      },
    ],
  ]);
});

it('rejects input fields the published schema does not have', () => {
  expect(schema.input.safeParse({ displayName: 'Launch', requestId: 'r1' }).success).toBe(false);
  expect(schema.input.safeParse({ members: sam }).success).toBe(false);
  expect(schema.input.parse({})).toEqual({});
});

it('serves the confirmation requirements the server cannot enforce, and what it does to the inputs', () => {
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
  expect(members.description).toContain(
    "The account's own address is left out if it is listed, before the members are counted.",
  );
  expect(members.description).toContain(
    'Case never sets two addresses apart, and neither do the dots in a gmail.com address; on any other domain dots do.',
  );
  expect(externalUserAllowed.description).toContain(
    'It is not sent for a consumer (gmail.com) account',
  );
  expect(historyOn.description).toContain('A direct message is never changed');
  expect(create_conversation.description).toContain(
    'Confirm with the user before setting externalUserAllowed to true or giving historyOn.',
  );
  expect(create_conversation.description).toContain(
    'The history of a direct message is never written',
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
