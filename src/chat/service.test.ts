import { expect, it } from 'bun:test';
import { isInvalidGrant, runAuthFlow } from '../auth/oauth.js';
import { fakeCredentials } from '../lib/testing/fake-credentials.js';
import { service } from './service.js';

it('registers Chat with shared OAuth', () => {
  expect(service.name).toBe('chat');
  expect(Object.keys(service.operations).sort()).toEqual([
    'add_membership',
    'list_memberships',
    'list_messages',
    'remove_membership',
    'search_messages',
    'update_membership',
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
