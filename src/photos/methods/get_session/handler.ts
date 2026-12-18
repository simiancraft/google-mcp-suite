import type { z } from 'zod';
import type { PhotosClient } from '../../client.js';
import { readSession } from '../../entities/PickingSession.js';
import type { schema } from './schema.js';

export async function handler(client: PhotosClient, args: z.infer<typeof schema.input>) {
  const { data } = await client.request({
    method: 'GET',
    url: `https://photospicker.googleapis.com/v1/sessions/${encodeURIComponent(args.sessionId)}`,
  });
  return readSession(data);
}
