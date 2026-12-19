import { expect, it } from 'bun:test';
import type { chat_v1 } from '@googleapis/chat';
import { handler } from './handler.js';
import { schema } from './schema.js';

const sam = 'sam@example.org';
const kim = 'kim@example.org';
const lee = 'lee@example.org';
const NAMED = 'spaceType = "SPACE"';
const GROUPS = 'spaceType = "GROUP_CHAT"';
const HUMANS = 'member.type = "HUMAN"';

const human = (email: string, state = 'JOINED'): chat_v1.Schema$Membership => ({
  member: { name: `users/${email.length}`, type: 'HUMAN', email },
  state,
});
const group = (id: string, displayName?: string): chat_v1.Schema$Space => ({
  name: `spaces/${id}`,
  spaceType: 'GROUP_CHAT',
  lastActiveTime: '2026-12-01T10:00:00Z',
  ...(displayName === undefined ? {} : { displayName }),
});
const status = (code: number, message: string) =>
  Object.assign(new Error(message), { status: code });
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

/**
 * A Chat client that answers from a script and records every call in order.
 * spaces.search and spaces.findGroupChats are present only so a test can prove
 * the handler never reaches for them.
 */
function stub(script: {
  spaces?: chat_v1.Schema$ListSpacesResponse[];
  directMessage?: chat_v1.Schema$Space | Error;
  members?: Record<string, (chat_v1.Schema$ListMembershipsResponse | Error)[]>;
}) {
  const calls: [string, unknown][] = [];
  const spacePages = [...(script.spaces ?? [])];
  const memberPages = Object.fromEntries(
    Object.entries(script.members ?? {}).map(([parent, pages]) => [parent, [...pages]]),
  );
  const record = (method: string) => async (params: unknown) => {
    calls.push([method, params]);
    return { data: {} };
  };
  const chat = {
    spaces: {
      list: async (params: unknown) => {
        calls.push(['spaces.list', params]);
        return { data: spacePages.shift() ?? {} };
      },
      findDirectMessage: async (params: unknown) => {
        calls.push(['spaces.findDirectMessage', params]);
        if (script.directMessage instanceof Error) throw script.directMessage;
        return { data: script.directMessage ?? {} };
      },
      search: record('spaces.search'),
      findGroupChats: record('spaces.findGroupChats'),
      members: {
        list: async (params: { parent: string }) => {
          calls.push(['spaces.members.list', params]);
          const page = memberPages[params.parent]?.shift() ?? {};
          if (page instanceof Error) throw page;
          return { data: page };
        },
      },
    },
  } as unknown as chat_v1.Chat;
  return { chat, calls };
}

it('lists joined named spaces whose name contains the query, anywhere and in any case', async () => {
  const { chat, calls } = stub({
    spaces: [
      {
        spaces: [
          {
            name: 'spaces/AAA',
            displayName: 'Q4 Launch Team',
            spaceType: 'SPACE',
            lastActiveTime: '2026-12-01T10:00:00Z',
            createTime: '2026-01-01T00:00:00Z',
          },
          { name: 'spaces/BBB', displayName: 'Lunch', spaceType: 'SPACE' },
          { name: 'spaces/CCC', displayName: 'prelaunch', spaceType: 'SPACE' },
          { name: 'spaces/DDD', spaceType: 'SPACE' },
        ],
      },
    ],
  });
  const result = schema.output.parse(await handler(chat, { spaceNameQuery: 'LAUNCH' }));
  expect(calls).toEqual([['spaces.list', { filter: NAMED, pageSize: 20 }]]);
  expect(plain(result)).toEqual({
    conversations: [
      {
        conversationId: 'spaces/AAA',
        displayName: 'Q4 Launch Team',
        conversationType: 'NAMED_SPACE',
        lastActiveTimestamp: '2026-12-01T10:00:00Z',
      },
      { conversationId: 'spaces/CCC', displayName: 'prelaunch', conversationType: 'NAMED_SPACE' },
    ],
  });
});

it('lists every joined named space for an absent or empty query', async () => {
  const page = {
    spaces: [
      { name: 'spaces/AAA', displayName: 'Launch', spaceType: 'SPACE' },
      { name: 'spaces/DDD' },
      {},
    ],
  };
  for (const args of [{}, { spaceNameQuery: '' }, { participants: [] }]) {
    const { chat, calls } = stub({ spaces: [page] });
    const result = schema.output.parse(await handler(chat, args));
    expect(calls).toEqual([['spaces.list', { filter: NAMED, pageSize: 20 }]]);
    expect(plain(result)).toEqual({
      conversations: [
        { conversationId: 'spaces/AAA', displayName: 'Launch', conversationType: 'NAMED_SPACE' },
        { conversationId: 'spaces/DDD' },
        {},
      ],
    });
  }
});

it('keeps the continuation token when the filter empties the page', async () => {
  const { chat, calls } = stub({
    spaces: [{ spaces: [{ name: 'spaces/BBB', displayName: 'Lunch' }], nextPageToken: 'g2' }],
  });
  const result = await handler(chat, { spaceNameQuery: 'launch', pageToken: 'g1', pageSize: 5 });
  expect(calls).toEqual([['spaces.list', { filter: NAMED, pageSize: 5, pageToken: 'g1' }]]);
  expect(schema.output.parse(result)).toEqual({ conversations: [], nextPageToken: 'g2' });
});

it('returns no token on the last page, even an empty one', async () => {
  for (const page of [{}, { spaces: [], nextPageToken: null }, { nextPageToken: '' }]) {
    const { chat } = stub({ spaces: [page] });
    const result = await handler(chat, {});
    expect(plain(schema.output.parse(result))).toEqual({ conversations: [] });
  }
});

it('defaults the page size to 20, caps it at 1000, and leaves a negative one for Google to reject', async () => {
  for (const [pageSize, sent] of [
    [undefined, 20],
    [0, 20],
    [1, 1],
    [1000, 1000],
    [1001, 1000],
    [-1, -1],
  ] as const) {
    const { chat, calls } = stub({});
    await handler(chat, { pageSize });
    expect(calls).toEqual([['spaces.list', { filter: NAMED, pageSize: sent }]]);
  }
});

it('finds the direct message with one participant by email alias', async () => {
  const { chat, calls } = stub({
    directMessage: {
      name: 'spaces/DM1',
      spaceType: 'DIRECT_MESSAGE',
      lastActiveTime: '2026-12-02T08:00:00Z',
      singleUserBotDm: false,
    },
  });
  const result = await handler(chat, { participants: ['Sam@Example.org'], pageSize: 500 });
  expect(calls).toEqual([['spaces.findDirectMessage', { name: `users/${sam}` }]]);
  expect(plain(schema.output.parse(result))).toEqual({
    conversations: [
      {
        conversationId: 'spaces/DM1',
        conversationType: 'DIRECT_MESSAGE',
        lastActiveTimestamp: '2026-12-02T08:00:00Z',
      },
    ],
  });
});

it('treats one person named twice as a direct message lookup', async () => {
  const { chat, calls } = stub({ directMessage: { name: 'spaces/DM1' } });
  const result = await handler(chat, { participants: [sam, 'SAM@example.org'] });
  expect(calls).toEqual([['spaces.findDirectMessage', { name: `users/${sam}` }]]);
  expect(plain(schema.output.parse(result))).toEqual({
    conversations: [{ conversationId: 'spaces/DM1' }],
  });
});

it('returns no conversation when Google reports no direct message, and lists nothing instead', async () => {
  for (const miss of [
    status(404, 'Requested entity was not found.'),
    Object.assign(new Error('not found'), { response: { status: 404 } }),
  ]) {
    const { chat, calls } = stub({ directMessage: miss });
    const result = await handler(chat, { participants: [sam] });
    expect(calls).toEqual([['spaces.findDirectMessage', { name: `users/${sam}` }]]);
    expect(plain(schema.output.parse(result))).toEqual({ conversations: [] });
  }
});

it('propagates any other direct message failure without a second call', async () => {
  for (const failure of [status(403, 'permission denied'), new Error('socket hang up')]) {
    const { chat, calls } = stub({ directMessage: failure });
    await expect(handler(chat, { participants: [sam] })).rejects.toThrow(failure.message);
    expect(calls).toEqual([['spaces.findDirectMessage', { name: `users/${sam}` }]]);
  }
});

it('filters the direct message by the display name Google stores', async () => {
  const named = stub({ directMessage: { name: 'spaces/DM1', displayName: 'Sam Rivera' } });
  const kept = await handler(named.chat, { participants: [sam], spaceNameQuery: 'river' });
  expect(schema.output.parse(kept).conversations).toEqual([
    { conversationId: 'spaces/DM1', displayName: 'Sam Rivera' },
  ]);

  const other = stub({ directMessage: { name: 'spaces/DM1', displayName: 'Sam Rivera' } });
  const dropped = await handler(other.chat, { participants: [sam], spaceNameQuery: 'kim' });
  expect(schema.output.parse(dropped)).toEqual({ conversations: [] });

  // REST usually stores no display name for a direct message, so a query finds nothing there.
  const unnamed = stub({ directMessage: { name: 'spaces/DM1', spaceType: 'DIRECT_MESSAGE' } });
  const empty = await handler(unnamed.chat, { participants: [sam], spaceNameQuery: 'sam' });
  expect(schema.output.parse(empty)).toEqual({ conversations: [] });
  expect(unnamed.calls).toEqual([['spaces.findDirectMessage', { name: `users/${sam}` }]]);
});

it('finds group chats that hold every participant, allowing extra members', async () => {
  const { chat, calls } = stub({
    spaces: [{ spaces: [group('G1'), group('G2'), group('G3')], nextPageToken: 'g2' }],
    members: {
      'spaces/G1': [{ memberships: [human('me@example.org'), human(kim), human(sam), human(lee)] }],
      'spaces/G2': [{ memberships: [human('me@example.org'), human(sam), human(lee)] }],
      'spaces/G3': [{ memberships: [human('Kim@Example.org'), human('SAM@example.org')] }],
    },
  });
  const result = await handler(chat, { participants: [sam, 'KIM@example.org'] });
  expect(calls).toEqual([
    ['spaces.list', { filter: GROUPS, pageSize: 20 }],
    ['spaces.members.list', { parent: 'spaces/G1', pageSize: 1000, filter: HUMANS }],
    ['spaces.members.list', { parent: 'spaces/G2', pageSize: 1000, filter: HUMANS }],
    ['spaces.members.list', { parent: 'spaces/G3', pageSize: 1000, filter: HUMANS }],
  ]);
  expect(plain(schema.output.parse(result))).toEqual({
    conversations: [
      {
        conversationId: 'spaces/G1',
        conversationType: 'GROUP_CHAT',
        lastActiveTimestamp: '2026-12-01T10:00:00Z',
      },
      {
        conversationId: 'spaces/G3',
        conversationType: 'GROUP_CHAT',
        lastActiveTimestamp: '2026-12-01T10:00:00Z',
      },
    ],
    nextPageToken: 'g2',
  });
});

it('pages a group chat membership until every participant is seen, and no further', async () => {
  const { chat, calls } = stub({
    spaces: [{ spaces: [group('G1'), group('G2')] }],
    members: {
      // Both participants are known after page two, so page three is never read.
      'spaces/G1': [
        { memberships: [human(sam)], nextPageToken: 'm2' },
        { memberships: [human(kim)], nextPageToken: 'm3' },
        { memberships: [human(lee)] },
      ],
      // Kim never appears, so every page is read before the group chat is passed over.
      'spaces/G2': [
        { memberships: [human(sam)], nextPageToken: 'n2' },
        { nextPageToken: 'n3' },
        { memberships: [human(lee)] },
      ],
    },
  });
  const result = await handler(chat, { participants: [sam, kim], pageSize: 2, pageToken: 'g1' });
  expect(calls).toEqual([
    ['spaces.list', { filter: GROUPS, pageSize: 2, pageToken: 'g1' }],
    ['spaces.members.list', { parent: 'spaces/G1', pageSize: 1000, filter: HUMANS }],
    [
      'spaces.members.list',
      { parent: 'spaces/G1', pageSize: 1000, filter: HUMANS, pageToken: 'm2' },
    ],
    ['spaces.members.list', { parent: 'spaces/G2', pageSize: 1000, filter: HUMANS }],
    [
      'spaces.members.list',
      { parent: 'spaces/G2', pageSize: 1000, filter: HUMANS, pageToken: 'n2' },
    ],
    [
      'spaces.members.list',
      { parent: 'spaces/G2', pageSize: 1000, filter: HUMANS, pageToken: 'n3' },
    ],
  ]);
  expect(schema.output.parse(result).conversations.map((c) => c.conversationId)).toEqual([
    'spaces/G1',
  ]);
  expect(result.nextPageToken).toBeUndefined();
});

it('does not count invited members, apps, or people whose email is hidden', async () => {
  const { chat } = stub({
    spaces: [{ spaces: [group('G1'), group('G2'), group('G3'), group('G4')], nextPageToken: 'g2' }],
    members: {
      'spaces/G1': [{ memberships: [human(sam), human(kim, 'INVITED')] }],
      'spaces/G2': [
        { memberships: [human(sam), { member: { type: 'BOT', email: kim }, state: 'JOINED' }] },
      ],
      'spaces/G3': [
        {
          memberships: [
            human(sam),
            { member: { name: 'users/2', type: 'HUMAN' }, state: 'JOINED' },
          ],
        },
      ],
      'spaces/G4': [{}],
    },
  });
  const result = await handler(chat, { participants: [sam, kim] });
  // The page matched nothing, and its token still continues the scan.
  expect(schema.output.parse(result)).toEqual({ conversations: [], nextPageToken: 'g2' });
});

it('matches group chat membership first, then applies the name query', async () => {
  const { chat, calls } = stub({
    spaces: [
      {
        spaces: [
          group('G1', 'Launch crew'),
          group('G2', 'Lunch'),
          group('G3'),
          group('G4', 'relaunch'),
        ],
      },
    ],
    members: {
      'spaces/G1': [{ memberships: [human(sam), human(kim)] }],
      // Both participants are here; only the name keeps these two out.
      'spaces/G2': [{ memberships: [human(sam), human(kim)] }],
      'spaces/G3': [{ memberships: [human(sam), human(kim)] }],
      'spaces/G4': [{ memberships: [human(sam)] }],
    },
  });
  const result = await handler(chat, { participants: [sam, kim], spaceNameQuery: 'launch' });
  // Membership is read for every listed group chat, including the names the query rejects.
  expect(calls).toEqual([
    ['spaces.list', { filter: GROUPS, pageSize: 20 }],
    ['spaces.members.list', { parent: 'spaces/G1', pageSize: 1000, filter: HUMANS }],
    ['spaces.members.list', { parent: 'spaces/G2', pageSize: 1000, filter: HUMANS }],
    ['spaces.members.list', { parent: 'spaces/G3', pageSize: 1000, filter: HUMANS }],
    ['spaces.members.list', { parent: 'spaces/G4', pageSize: 1000, filter: HUMANS }],
  ]);
  expect(schema.output.parse(result).conversations).toEqual([
    {
      conversationId: 'spaces/G1',
      displayName: 'Launch crew',
      conversationType: 'GROUP_CHAT',
      lastActiveTimestamp: '2026-12-01T10:00:00Z',
    },
  ]);
});

it('propagates a membership read failure on a group chat whose name fails the query', async () => {
  const { chat, calls } = stub({
    spaces: [{ spaces: [group('G1', 'Lunch'), group('G2', 'Launch crew')] }],
    members: {
      'spaces/G1': [status(403, 'permission denied')],
      'spaces/G2': [{ memberships: [human(sam), human(kim)] }],
    },
  });
  await expect(
    handler(chat, { participants: [sam, kim], spaceNameQuery: 'launch' }),
  ).rejects.toThrow('permission denied');
  expect(calls).toEqual([
    ['spaces.list', { filter: GROUPS, pageSize: 20 }],
    ['spaces.members.list', { parent: 'spaces/G1', pageSize: 1000, filter: HUMANS }],
  ]);
});

it('passes over a group chat that has no resource name to read membership from', async () => {
  const { chat, calls } = stub({
    spaces: [{ spaces: [{ spaceType: 'GROUP_CHAT' }, { name: null }, { name: '' }] }],
  });
  const result = await handler(chat, { participants: [sam, kim] });
  expect(calls).toEqual([['spaces.list', { filter: GROUPS, pageSize: 20 }]]);
  expect(plain(schema.output.parse(result))).toEqual({ conversations: [] });
});

it('propagates a membership read failure instead of skipping the group chat', async () => {
  const { chat, calls } = stub({
    spaces: [{ spaces: [group('G1'), group('G2')], nextPageToken: 'g2' }],
    members: {
      'spaces/G1': [status(403, 'permission denied')],
      'spaces/G2': [{ memberships: [human(sam), human(kim)] }],
    },
  });
  await expect(handler(chat, { participants: [sam, kim] })).rejects.toThrow('permission denied');
  expect(calls).toEqual([
    ['spaces.list', { filter: GROUPS, pageSize: 20 }],
    ['spaces.members.list', { parent: 'spaces/G1', pageSize: 1000, filter: HUMANS }],
  ]);
});

it('propagates a listing failure without retrying in the handler', async () => {
  let calls = 0;
  const chat = {
    spaces: {
      list: async () => {
        calls++;
        throw new Error('permission denied');
      },
    },
  } as unknown as chat_v1.Chat;
  await expect(handler(chat, {})).rejects.toThrow('permission denied');
  await expect(handler(chat, { participants: [sam, kim] })).rejects.toThrow('permission denied');
  expect(calls).toBe(2);
});

it('never widens access: no administrator flag, no space search, no group chat finder', async () => {
  const everyMode = [
    {},
    { spaceNameQuery: 'launch' },
    { participants: [sam] },
    { participants: [sam], spaceNameQuery: 'launch' },
    { participants: [sam, kim] },
    { participants: [sam, kim], spaceNameQuery: 'launch' },
  ];
  for (const args of everyMode) {
    const { chat, calls } = stub({
      spaces: [{ spaces: [group('G1', 'Launch')] }],
      directMessage: status(404, 'not found'),
      members: { 'spaces/G1': [{ memberships: [human(sam)] }] },
    });
    await handler(chat, args);
    expect(calls.length).toBeGreaterThan(0);
    for (const [method, params] of calls) {
      expect(['spaces.list', 'spaces.findDirectMessage', 'spaces.members.list']).toContain(method);
      expect(params).not.toHaveProperty('useAdminAccess');
      expect(params).not.toHaveProperty('showInvited');
      expect(params).not.toHaveProperty('showGroups');
    }
  }
});

it('refuses the development modes and invalid combinations before any call', async () => {
  const { chat, calls } = stub({});
  for (const [args, message] of [
    [{ discoverableSpaces: true }, 'discoverableSpaces is not supported'],
    [{ discoverableSpaces: true, spaceNameQuery: 'launch' }, 'discoverableSpaces is not supported'],
    [{ pendingInvites: true }, 'pendingInvites is not supported'],
    [
      { discoverableSpaces: true, pendingInvites: true },
      'discoverableSpaces and pendingInvites are mutually exclusive.',
    ],
    [
      { discoverableSpaces: true, participants: [sam] },
      'discoverableSpaces and participants are mutually exclusive.',
    ],
    [
      { pendingInvites: true, participants: [sam, kim] },
      'pendingInvites and participants are mutually exclusive.',
    ],
    [{ participants: ['Sam Rivera'] }, 'Each participants entry must be a single email address.'],
    [
      { participants: [sam, 'users/123'] },
      'Each participants entry must be a single email address.',
    ],
    [{ participants: [sam], pageToken: 'g1' }, 'pageToken is not valid with a single participant'],
  ] as const) {
    await expect(handler(chat, schema.input.parse(args))).rejects.toThrow(message);
  }
  expect(calls).toEqual([]);
});

it('searches normally when the development modes are explicitly off', async () => {
  const { chat, calls } = stub({ spaces: [{ spaces: [{ name: 'spaces/AAA' }] }] });
  const result = await handler(chat, { discoverableSpaces: false, pendingInvites: false });
  expect(calls).toEqual([['spaces.list', { filter: NAMED, pageSize: 20 }]]);
  expect(plain(schema.output.parse(result))).toEqual({
    conversations: [{ conversationId: 'spaces/AAA' }],
  });
});

it('rejects an unknown input key and a wrongly typed field at the schema', () => {
  expect(() => schema.input.parse({ spaceNameQueri: 'launch' })).toThrow();
  expect(() => schema.input.parse({ participants: sam })).toThrow();
  expect(() => schema.input.parse({ pageSize: 2.5 })).toThrow();
  expect(schema.input.parse({})).toEqual({});
});
