import { expect, it } from 'bun:test';
import { isInvalidGrant, runAuthFlow } from '../auth/oauth.js';
import { fakeCredentials } from '../lib/testing/fake-credentials.js';
import { service } from './service.js';

it('registers Tasks with shared OAuth and an empty operation surface', () => {
  expect(service.name).toBe('tasks');
  expect(service.operations).toEqual({});
  expect(service.runAuth).toBe(runAuthFlow);
  expect(service.staleCredentials).toBe(isInvalidGrant);
});

it('builds the Tasks client from the bound account’s stored credentials', async () => {
  const restore = fakeCredentials('someone');
  try {
    const client = await service.client('someone');
    expect(client.tasklists).toBeDefined();
    expect(client.tasks).toBeDefined();
    await expect(service.client('another')).rejects.toThrow(/another\.json/);
  } finally {
    restore();
  }
});
