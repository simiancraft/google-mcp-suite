import { describe, expect, it } from 'bun:test';
import { OAuth2Client } from 'google-auth-library';
import { grantedEmail } from './identity.js';

function clientAnswering(data: unknown): { client: OAuth2Client; urls: string[] } {
  const urls: string[] = [];
  const client = new OAuth2Client('id', 'secret');
  client.request = (async (options: { url: string }) => {
    urls.push(options.url);
    return { data };
  }) as never;
  return { client, urls };
}

describe('grantedEmail', () => {
  it("reads the profile's address from Gmail", async () => {
    const { client, urls } = clientAnswering({ emailAddress: 'me@example.com', messagesTotal: 3 });
    expect(await grantedEmail(client)).toBe('me@example.com');
    expect(urls).toEqual(['https://gmail.googleapis.com/gmail/v1/users/me/profile']);
  });

  it('rejects a response without an address', async () => {
    await expect(grantedEmail(clientAnswering({}).client)).rejects.toThrow();
  });
});
