import { expect, it } from 'bun:test';
import type { chat_v1 } from '@googleapis/chat';
import { Role } from '../../entities/Membership.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

const conversationId = 'spaces/ABC';
const memberEmail = 'sam@example.org';
const name = 'spaces/ABC/members/1';
const sam = { name: 'users/1', displayName: 'Sam', email: memberEmail, type: 'HUMAN' };

function stub(current: chat_v1.Schema$Membership, updated: chat_v1.Schema$Membership = {}) {
  const calls: unknown[] = [];
  const chat = {
    spaces: {
      members: {
        get: async (params: unknown) => {
          calls.push(['get', params]);
          return { data: current };
        },
        patch: async (params: unknown) => {
          calls.push(['patch', params]);
          return { data: updated };
        },
      },
    },
  } as unknown as chat_v1.Chat;
  return { chat, calls };
}

it('resolves the member by email, then patches only the role by canonical name', async () => {
  const { chat, calls } = stub(
    { name, member: sam, state: 'JOINED', role: 'ROLE_MEMBER' },
    { name, member: sam, state: 'JOINED', role: 'ROLE_ASSISTANT_MANAGER' },
  );
  const result = await handler(chat, { conversationId, memberEmail, role: 'ASSISTANT_MANAGER' });
  expect(calls).toEqual([
    ['get', { name: 'spaces/ABC/members/sam@example.org' }],
    ['patch', { name, updateMask: 'role', requestBody: { role: 'ROLE_ASSISTANT_MANAGER' } }],
  ]);
  expect(schema.output.parse(result)).toEqual({
    member: { userId: 'users/1', displayName: 'Sam', email: memberEmail, userType: 'HUMAN' },
    state: 'JOINED',
    role: 'ASSISTANT_MANAGER',
  });
});

it('writes every role in REST vocabulary', async () => {
  for (const role of Role.options) {
    const { chat, calls } = stub({ name });
    const result = await handler(chat, { conversationId, memberEmail, role });
    expect(calls[1]).toEqual([
      'patch',
      { name, updateMask: 'role', requestBody: { role: `ROLE_${role}` } },
    ]);
    expect(JSON.parse(JSON.stringify(schema.output.parse(result)))).toEqual({});
  }
});

it('refuses the unspecified role at the schema', () => {
  const args = { conversationId, memberEmail };
  expect(schema.input.safeParse({ ...args, role: 'ROLE_UNSPECIFIED' }).success).toBe(false);
  expect(schema.input.safeParse(args).success).toBe(false);
  expect(schema.input.safeParse({ ...args, role: 'MANAGER' }).success).toBe(true);
});

it('changes nothing when the lookup names no membership in this conversation', async () => {
  for (const current of [{}, { name: null }, { name: 'spaces/OTHER/members/1' }]) {
    const { chat, calls } = stub(current);
    await expect(handler(chat, { conversationId, memberEmail, role: 'MEMBER' })).rejects.toThrow(
      'no role was changed',
    );
    expect(calls).toHaveLength(1);
  }
});

it('refuses a malformed conversation or email before calling Google', async () => {
  const { chat, calls } = stub({ name });
  await expect(
    handler(chat, { conversationId: 'spaces/ABC/members/1', memberEmail, role: 'MEMBER' }),
  ).rejects.toThrow('conversationId');
  await expect(
    handler(chat, { conversationId, memberEmail: 'users/1', role: 'MEMBER' }),
  ).rejects.toThrow('memberEmail');
  expect(calls).toEqual([]);
});

it('does not patch when the lookup is rejected, and propagates a patch rejection once', async () => {
  const calls: string[] = [];
  const chat = (found: boolean) =>
    ({
      spaces: {
        members: {
          get: async () => {
            calls.push('get');
            if (!found) throw new Error('not found');
            return { data: { name } };
          },
          patch: async () => {
            calls.push('patch');
            throw new Error('permission denied');
          },
        },
      },
    }) as unknown as chat_v1.Chat;
  const args = { conversationId, memberEmail, role: 'MANAGER' as const };
  await expect(handler(chat(false), args)).rejects.toThrow('not found');
  expect(calls).toEqual(['get']);
  await expect(handler(chat(true), args)).rejects.toThrow('permission denied');
  expect(calls).toEqual(['get', 'get', 'patch']);
});
