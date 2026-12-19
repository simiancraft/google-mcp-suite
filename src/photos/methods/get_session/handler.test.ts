import { expect, it } from 'bun:test';
import type { PhotosClient } from '../../client.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

const session = {
  id: 's/1',
  pickerUri: 'https://photos.google.com/picker/s1',
  expireTime: '2099-01-01T00:00:00Z',
};
const args = schema.input.parse({ sessionId: session.id });

it('reads the same session once per poll through readiness', async () => {
  const calls: unknown[] = [];
  const pending = {
    ...session,
    mediaItemsSet: false,
    pollingConfig: { pollInterval: '2s', timeoutIn: '60s' },
  };
  const ready = { ...session, mediaItemsSet: true };
  const client = {
    request: async (params: unknown) => {
      calls.push(params);
      return { data: calls.length === 1 ? pending : ready };
    },
  } as unknown as PhotosClient;
  for (const expected of [pending, ready]) {
    expect(schema.output.parse(await handler(client, args))).toStrictEqual(expected);
  }
  const request = { method: 'GET', url: 'https://photospicker.googleapis.com/v1/sessions/s%2F1' };
  expect(calls).toStrictEqual([request, request]);
});

it('reports missing and expired sessions instead of returning pending', async () => {
  const missing = {
    request: async () => {
      throw new Error('NOT_FOUND');
    },
  } as unknown as PhotosClient;
  await expect(handler(missing, args)).rejects.toThrow('NOT_FOUND');
  const expired = {
    request: async () => ({ data: { ...session, expireTime: '2000-01-01T00:00:00Z' } }),
  } as unknown as PhotosClient;
  await expect(handler(expired, args)).rejects.toThrow('expired');
});
