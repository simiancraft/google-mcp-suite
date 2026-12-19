import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import type { PhotosClient } from '../../client.js';
import { projectPickedMediaItem, type RestPickedMediaItem } from '../../lib/pickedMediaItem.js';
import type { schema } from './schema.js';

export async function handler(
  client: PhotosClient,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await client.request<{
    mediaItems?: RestPickedMediaItem[];
    nextPageToken?: string;
  }>({
    method: 'GET',
    url: 'https://photospicker.googleapis.com/v1/mediaItems',
    params: forGoogle({
      sessionId: args.sessionId,
      pageSize: args.pageSize,
      pageToken: args.pageToken,
    }),
  });
  return {
    mediaItems: (data.mediaItems ?? []).map(projectPickedMediaItem),
    nextPageToken: data.nextPageToken,
  };
}
