import { expect, it } from 'bun:test';
import type { chat_v1 } from '@googleapis/chat';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { isInvalidGrant, runAuthFlow } from '../auth/oauth.js';
import { createServer } from '../lib/server.js';
import { fakeCredentials } from '../lib/testing/fake-credentials.js';
import { service } from './service.js';

it('registers Chat with shared OAuth', () => {
  expect(service.name).toBe('chat');
  expect(Object.keys(service.operations).sort()).toEqual([
    'add_membership',
    'add_reaction',
    'create_conversation',
    'get_notification_settings',
    'list_memberships',
    'list_messages',
    'mark_as_read',
    'mark_as_unread',
    'remove_membership',
    'search_conversations',
    'search_messages',
    'send_message',
    'update_membership',
    'update_notification_settings',
  ]);
  expect(service.runAuth).toBe(runAuthFlow);
  expect(service.staleCredentials).toBe(isInvalidGrant);
});

it('builds the Chat client from the bound account’s stored credentials', async () => {
  const restore = fakeCredentials('someone');
  try {
    const client = await service.client('someone');
    expect(client.spaces.messages).toBeDefined();
    await expect(service.client('another')).rejects.toThrow(/another\.json/);
  } finally {
    restore();
  }
});

it('never replays a send after a credential refresh, and replays a reaction once', async () => {
  const sends: unknown[] = [];
  const reactions: unknown[] = [];
  const stale = async () => {
    throw Object.assign(new Error('invalid_grant'), {
      response: { data: { error: 'invalid_grant' } },
    });
  };
  const staleClient = {
    spaces: { messages: { create: stale, reactions: { create: stale } } },
  } as unknown as chat_v1.Chat;
  const healedClient = {
    spaces: {
      messages: {
        create: async (params: unknown) => {
          sends.push(params);
          return { data: {} };
        },
        reactions: {
          create: async (params: unknown) => {
            reactions.push(params);
            return { data: {} };
          },
        },
      },
    },
  } as unknown as chat_v1.Chat;
  const connect = async () => {
    const builds = [staleClient];
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const mcp = await createServer(
      { ...service, client: async () => builds.shift() ?? healedClient },
      'someone',
    );
    await mcp.connect(serverTransport);
    const client = new Client({ name: 'test-client', version: '0' });
    await client.connect(clientTransport);
    return client;
  };

  const sender = await connect();
  const sent = await sender.callTool({
    name: 'send_message',
    arguments: { conversationId: 'spaces/ABC', messageText: 'hello' },
  });
  expect(sent.isError).toBe(true);
  expect((sent.content as [{ text: string }])[0].text).toContain(
    'stale credentials, now reloaded from disk; retry send_message',
  );
  expect(sends).toEqual([]);
  await sender.close();

  const reactor = await connect();
  const reacted = await reactor.callTool({
    name: 'add_reaction',
    arguments: { messageId: 'spaces/ABC/messages/M', emoji: '👍' },
  });
  expect(reacted.isError).toBeFalsy();
  expect(reacted.structuredContent).toEqual({});
  expect(reactions).toEqual([
    { parent: 'spaces/ABC/messages/M', requestBody: { emoji: { unicode: '👍' } } },
  ]);
  await reactor.close();
});
