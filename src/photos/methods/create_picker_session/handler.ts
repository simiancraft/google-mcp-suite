import { Readable } from 'node:stream';
import type { z } from 'zod';
import type { PhotosClient } from '../../client.js';
import { readSession } from '../../entities/PickingSession.js';
import type { schema } from './schema.js';

export async function handler(client: PhotosClient, args: z.infer<typeof schema.input>) {
  const { data } = await client.request({
    method: 'POST',
    url: 'https://photospicker.googleapis.com/v1/sessions',
    retry: false,
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    // OAuth2Client can replay even a retry-disabled POST on 401/403, except for streams.
    data: Readable.from([Buffer.from(JSON.stringify(args))]),
  });
  return readSession(data);
}
