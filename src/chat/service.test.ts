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
    'add_reaction',
    'list_messages',
    'search_messages',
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

it('replays a reaction once after a credential refresh', async () => {
  const reactions: unknown[] = [];
  const staleClient = {
    spaces: {
      messages: {
        reactions: {
          create: async () => {
            throw Object.assign(new Error('invalid_grant'), {
              response: { data: { error: 'invalid_grant' } },
            });
          },
        },
      },
    },
  } as unknown as chat_v1.Chat;
  const healedClient = {
    spaces: {
      messages: {
        reactions: {
          create: async (params: unknown) => {
            reactions.push(params);
            return { data: {} };
          },
        },
      },
    },
  } as unknown as chat_v1.Chat;
  const builds = [staleClient];
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const mcp = await createServer(
    { ...service, client: async () => builds.shift() ?? healedClient },
    'someone',
  );
  await mcp.connect(serverTransport);
  const client = new Client({ name: 'test-client', version: '0' });
  await client.connect(clientTransport);

  const reacted = await client.callTool({
    name: 'add_reaction',
    arguments: { messageId: 'spaces/ABC/messages/M', emoji: '👍' },
  });
  expect(reacted.isError).toBeFalsy();
  expect(reacted.structuredContent).toEqual({});
  expect(reactions).toEqual([
    { parent: 'spaces/ABC/messages/M', requestBody: { emoji: { unicode: '👍' } } },
  ]);
  await client.close();
});
