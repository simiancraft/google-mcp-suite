import { expect, it } from 'bun:test';
import type { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { OAuth2Client } from 'google-auth-library';
import type { PhotosClient } from '../../client.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

it('creates one pending session with default or explicit selection settings', async () => {
  for (const args of [{}, { pickingConfig: { maxItemCount: '1' } }]) {
    const calls: unknown[] = [];
    const session = {
      id: 's1',
      pickerUri: 'https://photos.google.com/picker/s1',
      expireTime: '2099-01-01T00:00:00Z',
      pollingConfig: { pollInterval: '2s', timeoutIn: '60s' },
      ...args,
    };
    const client = {
      request: async ({ data, ...params }: { data: Readable }) => {
        calls.push({ ...params, data: JSON.parse(await text(data)) });
        return { data: session };
      },
    } as unknown as PhotosClient;
    const result = await handler(client, schema.input.parse(args));
    expect(calls).toStrictEqual([
      {
        method: 'POST',
        url: 'https://photospicker.googleapis.com/v1/sessions',
        headers: { 'Content-Type': 'application/json' },
        retry: false,
        redirect: 'error',
        data: args,
      },
    ]);
    expect(schema.output.parse(result)).toStrictEqual({ ...session, mediaItemsSet: false });
  }
});

it('surfaces quota failures without repeating creation', async () => {
  let calls = 0;
  const client = {
    request: async () => {
      calls++;
      throw new Error('RESOURCE_EXHAUSTED');
    },
  } as unknown as PhotosClient;
  await expect(handler(client, {})).rejects.toThrow('RESOURCE_EXHAUSTED');
  expect(calls).toBe(1);
});

it('prevents OAuth refresh from replaying a forbidden creation', async () => {
  const client = new OAuth2Client();
  client.setCredentials({ access_token: 'fake', refresh_token: 'fake' });
  const requests: string[] = [];
  client.transporter.defaults.fetchImplementation = async (url) => {
    requests.push(String(url));
    return Response.json({ error: { message: 'Forbidden' } }, { status: 403 });
  };
  await expect(handler(client, {})).rejects.toThrow();
  expect(requests).toEqual(['https://photospicker.googleapis.com/v1/sessions']);
});
