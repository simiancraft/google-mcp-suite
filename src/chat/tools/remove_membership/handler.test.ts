import { expect, it } from 'bun:test';
import type { chat_v1 } from '@googleapis/chat';
import { handler } from './handler.js';
import { schema } from './schema.js';

const conversationId = 'spaces/ABC';

/** A space holding two people; delete resolves a name by member ID or by email, as Google does. */
function stub() {
  const calls: unknown[] = [];
  const memberships = [
    { name: 'spaces/ABC/members/1', member: { name: 'users/1', email: 'sam@example.org' } },
    { name: 'spaces/ABC/members/2', member: { name: 'users/2', email: 'alex@example.org' } },
  ];
  const chat = {
    spaces: {
      members: {
        delete: async (params: { name: string }) => {
          calls.push(params);
          const at = memberships.findIndex(
            (m) =>
              m.name === params.name ||
              `${conversationId}/members/${m.member.email}` === params.name,
          );
          if (at < 0) throw new Error('not found');
          return { data: memberships.splice(at, 1)[0] };
        },
      },
    },
  } as unknown as chat_v1.Chat;
  return { chat, calls, remaining: () => memberships.map((m) => m.name) };
}

it('removes one person by email and returns nothing of the deleted membership', async () => {
  const { chat, calls, remaining } = stub();
  const result = await handler(chat, { conversationId, memberEmail: 'sam@example.org' });
  expect(calls).toEqual([{ name: 'spaces/ABC/members/sam@example.org' }]);
  expect(result).toStrictEqual({});
  expect(schema.output.parse(result)).toStrictEqual({});
  expect(remaining()).toEqual(['spaces/ABC/members/2']);
});

it('removes one member by users/{user} name', async () => {
  const { chat, calls, remaining } = stub();
  expect(await handler(chat, { conversationId, memberId: 'users/2' })).toStrictEqual({});
  expect(calls).toEqual([{ name: 'spaces/ABC/members/2' }]);
  expect(remaining()).toEqual(['spaces/ABC/members/1']);
});

it('requires exactly one of memberEmail or memberId before calling Google', async () => {
  const { chat, calls, remaining } = stub();
  for (const args of [{}, { memberEmail: 'sam@example.org', memberId: 'users/1' }]) {
    await expect(handler(chat, { conversationId, ...args })).rejects.toThrow(
      'Provide exactly one of memberEmail or memberId.',
    );
  }
  expect(calls).toEqual([]);
  expect(remaining()).toHaveLength(2);
});

it('refuses the aliases and names the REST API cannot remove', async () => {
  const { chat, calls, remaining } = stub();
  await expect(handler(chat, { conversationId, memberId: 'users/me' })).rejects.toThrow(
    'users/me is not supported',
  );
  for (const memberId of ['users/app', 'groups/G', '1', 'users/', 'users/1/x', 'users/1?x=1', '']) {
    await expect(handler(chat, { conversationId, memberId })).rejects.toThrow(
      'memberId must be a users/{user} name',
    );
  }
  expect(calls).toEqual([]);
  expect(remaining()).toHaveLength(2);
});

it('refuses a malformed conversation or email before calling Google', async () => {
  const { chat, calls, remaining } = stub();
  await expect(
    handler(chat, { conversationId: 'spaces/ABC/members/1', memberId: 'users/2' }),
  ).rejects.toThrow('conversationId');
  await expect(handler(chat, { conversationId, memberEmail: 'users/1' })).rejects.toThrow(
    'memberEmail',
  );
  expect(calls).toEqual([]);
  expect(remaining()).toHaveLength(2);
});

it('propagates a Google rejection without retrying in the handler', async () => {
  const { chat, calls, remaining } = stub();
  await expect(handler(chat, { conversationId, memberId: 'users/3' })).rejects.toThrow('not found');
  expect(calls).toEqual([{ name: 'spaces/ABC/members/3' }]);
  expect(remaining()).toHaveLength(2);
});
