import { expect, it } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { OAuth2Client } from 'google-auth-library';
import { isInvalidGrant, runAuthFlow } from '../auth/oauth.js';
import { createServer } from '../lib/server.js';
import { fakeCredentials } from '../lib/testing/fake-credentials.js';
import type { ChatClient } from './operation.js';
import { service } from './service.js';

it('registers Chat with shared OAuth', () => {
  expect(service.name).toBe('chat');
  expect(Object.keys(service.operations).sort()).toEqual([
    'add_membership',
    'add_reaction',
    'create_conversation',
    'download_media',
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
    'upload_media',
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
    // The account is read through the same credentials, from Gmail's profile, on request only.
    const urls: string[] = [];
    const auth = client.context._options.auth as OAuth2Client;
    auth.request = (async (options: { url: string }) => {
      urls.push(options.url);
      return { data: { emailAddress: 'Someone@Example.org' } };
    }) as never;
    expect(urls).toEqual([]);
    expect(await client.account()).toEqual({ email: 'someone@example.org', consumer: false });
    expect(urls).toEqual(['https://gmail.googleapis.com/gmail/v1/users/me/profile']);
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
  } as unknown as ChatClient;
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
  } as unknown as ChatClient;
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
