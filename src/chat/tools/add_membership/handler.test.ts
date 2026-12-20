import { expect, it } from 'bun:test';
import type { chat_v1 } from '@googleapis/chat';
import { handler } from './handler.js';
import { schema } from './schema.js';

const conversationId = 'spaces/ABC';
const memberEmail = 'sam@example.org';

function stub(data: chat_v1.Schema$Membership) {
  const calls: unknown[] = [];
  const chat = {
    spaces: {
      members: {
        create: async (params: unknown) => {
          calls.push(params);
          return { data };
        },
      },
    },
  } as unknown as chat_v1.Chat;
  return { chat, calls };
}

it('adds one person by email and projects the created membership', async () => {
  const { chat, calls } = stub({
    name: 'spaces/ABC/members/1',
    member: { name: 'users/1', type: 'HUMAN' },
    state: 'JOINED',
    role: 'ROLE_MEMBER',
    createTime: '2026-01-01T00:00:00Z',
  });
  const result = schema.output.parse(await handler(chat, { conversationId, memberEmail }));
  expect(calls).toEqual([
    {
      parent: conversationId,
      requestBody: { member: { name: 'users/sam@example.org', type: 'HUMAN' } },
    },
  ]);
  expect(JSON.parse(JSON.stringify(result))).toEqual({
    member: { userId: 'users/1', userType: 'HUMAN' },
    state: 'JOINED',
    role: 'MEMBER',
  });
});

it('reports an invitation as INVITED and tolerates a sparse response', async () => {
  const invited = stub({ member: { name: 'users/2', type: 'HUMAN' }, state: 'INVITED' });
  const result = await handler(invited.chat, { conversationId, memberEmail });
  expect(schema.output.parse(result).state).toBe('INVITED');

  const sparse = stub({});
  const empty = schema.output.parse(await handler(sparse.chat, { conversationId, memberEmail }));
  expect(JSON.parse(JSON.stringify(empty))).toEqual({});
});

it('requires exactly one of memberEmail or groupEmail before calling Google', async () => {
  const { chat, calls } = stub({});
  for (const args of [{}, { memberEmail, groupEmail: 'team@example.org' }]) {
    await expect(handler(chat, { conversationId, ...args })).rejects.toThrow(
      'Provide exactly one of memberEmail or groupEmail.',
    );
  }
  expect(calls).toEqual([]);
});

it('refuses a Google Group by email without calling Google', async () => {
  const { chat, calls } = stub({});
  await expect(handler(chat, { conversationId, groupEmail: 'team@example.org' })).rejects.toThrow(
    'groupEmail is not supported',
  );
  expect(calls).toEqual([]);
});

it('refuses a malformed conversation or email before calling Google', async () => {
  const { chat, calls } = stub({});
  await expect(handler(chat, { conversationId: 'spaces/ABC/x', memberEmail })).rejects.toThrow(
    'conversationId',
  );
  for (const email of ['', 'sam', 'sam@example.org/x', 'a@b@c', 'sam@example.org?x=1', 'a b@c.d']) {
    await expect(handler(chat, { conversationId, memberEmail: email })).rejects.toThrow(
      'memberEmail',
    );
  }
  expect(calls).toEqual([]);
});

it('propagates a Google rejection without retrying in the handler', async () => {
  let calls = 0;
  const chat = {
    spaces: {
      members: {
        create: async () => {
          calls++;
          throw new Error('already exists');
        },
      },
    },
  } as unknown as chat_v1.Chat;
  await expect(handler(chat, { conversationId, memberEmail })).rejects.toThrow('already exists');
  expect(calls).toBe(1);
});
