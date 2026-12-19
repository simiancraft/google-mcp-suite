import { expect, it } from 'bun:test';
import type { chat_v1 } from '@googleapis/chat';
import { handler } from './handler.js';
import { schema } from './schema.js';

const conversationId = 'spaces/ABC';
const sam = { name: 'users/1', displayName: 'Sam', email: 'sam@example.org', type: 'HUMAN' };
const bot = { name: 'users/9', displayName: 'Helper', type: 'BOT' };

function stub(...pages: chat_v1.Schema$ListMembershipsResponse[]) {
  const calls: unknown[] = [];
  const chat = {
    spaces: {
      members: {
        list: async (params: unknown) => {
          calls.push(params);
          return { data: pages[calls.length - 1] ?? {} };
        },
      },
    },
  } as unknown as chat_v1.Chat;
  return { chat, calls };
}

it('lists people first, unfiltered, with the hosted default size', async () => {
  const { chat, calls } = stub({
    memberships: [
      { name: 'spaces/ABC/members/1', member: sam, state: 'JOINED', role: 'ROLE_MANAGER' },
      { name: 'spaces/ABC/members/9', member: bot, state: 'JOINED', role: 'ROLE_MEMBER' },
    ],
  });
  const result = schema.output.parse(await handler(chat, { conversationId }));
  expect(calls).toEqual([{ parent: conversationId, pageSize: 20 }]);
  expect(result).toEqual({
    memberships: [
      {
        member: {
          userId: 'users/1',
          displayName: 'Sam',
          email: 'sam@example.org',
          userType: 'HUMAN',
        },
        state: 'JOINED',
        role: 'MANAGER',
      },
    ],
    nextPageToken: 'apps:',
  });
});

it('continues the people phase with the Google cursor and the caller filter', async () => {
  const { chat, calls } = stub({
    memberships: [{ member: { name: 'users/2', type: 'HUMAN' }, state: 'INVITED' }],
    nextPageToken: 'g2',
  });
  const result = await handler(chat, {
    conversationId,
    pageSize: 51,
    pageToken: 'people:g1',
    membershipFilter: 'JOINED_AND_INVITED',
  });
  expect(calls).toEqual([
    { parent: conversationId, pageSize: 50, pageToken: 'g1', showInvited: true },
  ]);
  expect(JSON.parse(JSON.stringify(schema.output.parse(result)))).toEqual({
    memberships: [{ member: { userId: 'users/2', userType: 'HUMAN' }, state: 'INVITED' }],
    nextPageToken: 'people:g2',
  });
});

it('lists only Chat apps in the final phase and ends without a token', async () => {
  const { chat, calls } = stub({
    memberships: [{ member: bot, state: 'JOINED', role: 'ROLE_MEMBER' }],
  });
  const result = await handler(chat, {
    conversationId,
    pageToken: 'apps:',
    membershipFilter: 'JOINED_ONLY',
    includeGroups: true,
  });
  expect(calls).toEqual([{ parent: conversationId, pageSize: 20, filter: 'member.type = "BOT"' }]);
  expect(JSON.parse(JSON.stringify(schema.output.parse(result)))).toEqual({
    memberships: [
      {
        member: { userId: 'users/9', displayName: 'Helper', userType: 'APP' },
        state: 'JOINED',
        role: 'MEMBER',
      },
    ],
    groupMemberships: [],
  });
});

it('keeps paging apps with their own cursor', async () => {
  const { chat, calls } = stub({ nextPageToken: 'b2' });
  const result = await handler(chat, { conversationId, pageToken: 'apps:b1', pageSize: 5 });
  expect(calls).toEqual([
    { parent: conversationId, pageSize: 5, pageToken: 'b1', filter: 'member.type = "BOT"' },
  ]);
  expect(schema.output.parse(result)).toEqual({ memberships: [], nextPageToken: 'apps:b2' });
});

it('returns Google Groups separately only when asked for them', async () => {
  const page = {
    memberships: [
      { groupMember: { name: 'groups/G' }, state: 'JOINED', role: 'ROLE_MEMBER' },
      { member: sam, state: 'JOINED' },
      {},
    ],
  };
  const asked = stub(page);
  const result = await handler(asked.chat, { conversationId, includeGroups: true });
  expect(asked.calls).toEqual([{ parent: conversationId, pageSize: 20, showGroups: true }]);
  expect(JSON.parse(JSON.stringify(schema.output.parse(result)))).toEqual({
    memberships: [
      {
        member: {
          userId: 'users/1',
          displayName: 'Sam',
          email: 'sam@example.org',
          userType: 'HUMAN',
        },
        state: 'JOINED',
      },
      {},
    ],
    nextPageToken: 'apps:',
    groupMemberships: [{ groupId: 'groups/G', state: 'JOINED' }],
  });

  const unasked = stub(page);
  const plain = await handler(unasked.chat, { conversationId, includeGroups: false });
  expect(unasked.calls).toEqual([{ parent: conversationId, pageSize: 20 }]);
  expect(schema.output.parse(plain).groupMemberships).toBeUndefined();
  expect(plain.memberships).toHaveLength(2);
});

it('uses the default size for non-positive values', async () => {
  for (const pageSize of [0, -3]) {
    const { chat, calls } = stub({});
    await handler(chat, { conversationId, pageSize });
    expect(calls).toEqual([{ parent: conversationId, pageSize: 20 }]);
  }
});

it('refuses a malformed conversation or a foreign token before listing', async () => {
  const { chat, calls } = stub({});
  await expect(handler(chat, { conversationId: 'spaces/ABC/members/1' })).rejects.toThrow(
    'conversationId',
  );
  await expect(handler(chat, { conversationId, pageToken: 'opaque' })).rejects.toThrow('pageToken');
  expect(calls).toEqual([]);
});

it('propagates a Google rejection without retrying in the handler', async () => {
  let calls = 0;
  const chat = {
    spaces: {
      members: {
        list: async () => {
          calls++;
          throw new Error('permission denied');
        },
      },
    },
  } as unknown as chat_v1.Chat;
  await expect(handler(chat, { conversationId })).rejects.toThrow('permission denied');
  expect(calls).toBe(1);
});
