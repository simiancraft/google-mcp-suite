import { expect, it } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { tokenPath } from '../auth/config.js';
import { isInvalidGrant, runAuthFlow } from '../auth/oauth.js';
import { SOURCE_META_KEY } from '../lib/operation.js';
import { createServer } from '../lib/server.js';
import { fakeCredentials } from '../lib/testing/fake-credentials.js';
import { service } from './service.js';

it('serves the Photos methods with shared auth recovery', async () => {
  const restore = fakeCredentials('first');
  const mcp = new Client({ name: 'test-client', version: '0' });
  try {
    expect(service.name).toBe('photos');
    expect(service.runAuth).toBe(runAuthFlow);
    expect(service.staleCredentials).toBe(isInvalidGrant);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = await createServer(service, 'first');
    await server.connect(serverTransport);
    await mcp.connect(clientTransport);
    const { tools } = await mcp.listTools();
    expect(
      Object.fromEntries(tools.map((tool) => [tool.name, tool._meta?.[SOURCE_META_KEY]])),
    ).toEqual({
      create_picker_session:
        'https://developers.google.com/photos/picker/reference/rest/v1/sessions/create',
      get_session: 'https://developers.google.com/photos/picker/reference/rest/v1/sessions/get',
      list_picked_media_items:
        'https://developers.google.com/photos/picker/reference/rest/v1/mediaItems/list',
      download_media_item: 'https://developers.google.com/photos/picker/guides/media-items',
    });
  } finally {
    restore();
    await mcp.close();
  }
});

it('isolates authenticated Picker requests by account', async () => {
  const restore = fakeCredentials('first');
  try {
    process.env['GOOGLE_MCP_ACCOUNT'] = 'first';
    writeFileSync(
      tokenPath('second'),
      JSON.stringify({ access_token: 'second-access', refresh_token: 'second-refresh' }),
    );
    const first = await service.client(undefined);
    const second = await service.client('second');
    await expect(service.client('missing')).rejects.toThrow(/missing\.json/);
    const headers: (string | null)[] = [];
    for (const client of [second, first]) {
      await client.request({
        url: 'https://photospicker.googleapis.com/v1/sessions/example',
        fetchImplementation: async (_, options) => {
          headers.push(new Headers(options?.headers).get('authorization'));
          return Response.json({});
        },
      });
    }
    expect(headers).toEqual(['Bearer second-access', 'Bearer fake-access']);
  } finally {
    restore();
  }
});
