import { expect, it } from 'bun:test';
import { OAuth2Client } from 'google-auth-library';
import type { PhotosClient } from '../../client.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

const url = 'https://photospicker.googleapis.com/v1/mediaItems';
const plate = {
  id: 'plate-1',
  createTime: '2026-08-02T15:00:00Z',
  type: 'PHOTO' as const,
  mediaFile: {
    baseUrl: 'https://lh3.googleusercontent.com/p/fixture',
    mimeType: 'image/jpeg',
    filename: 'plate.jpg',
    mediaFileMetadata: {
      width: 4032,
      height: 3024,
      cameraMake: 'Example',
      cameraModel: 'Phone',
      photoMetadata: {
        focalLength: 6.9,
        apertureFNumber: 1.8,
        isoEquivalent: 50,
        exposureTime: '0.008s',
      },
    },
  },
};
const scan = {
  id: 'scan-2',
  createTime: '2026-08-03T09:30:00.123Z',
  type: 'PHOTO' as const,
  mediaFile: {
    baseUrl: 'https://lh3.googleusercontent.com/p/scan',
    mimeType: 'image/png',
    filename: 'scan.png',
    mediaFileMetadata: { width: 800, height: 600 },
  },
};
const clip = {
  id: 'clip-3',
  createTime: '2026-08-04T10:00:00Z',
  type: 'VIDEO' as const,
  mediaFile: {
    baseUrl: 'https://lh3.googleusercontent.com/p/clip',
    mimeType: 'video/mp4',
    filename: 'clip.mp4',
    mediaFileMetadata: {
      width: 1920,
      height: 1080,
      videoMetadata: { fps: 29.97, processingStatus: 'READY' as const },
    },
  },
};

function stub(pages: unknown[]) {
  const calls: unknown[] = [];
  const client = {
    request: async (params: unknown) => {
      calls.push(params);
      return { data: pages[calls.length - 1] };
    },
  } as unknown as PhotosClient;
  return { client, calls };
}

it('follows REST pagination through an empty page, preserving metadata and the download URL', async () => {
  const { client, calls } = stub([
    { mediaItems: [plate, scan], nextPageToken: 'p2' },
    { nextPageToken: 'p3' },
    { mediaItems: [clip] },
  ]);
  const first = schema.output.parse(
    await handler(client, schema.input.parse({ sessionId: 's/1', pageSize: 2 })),
  );
  const second = schema.output.parse(
    await handler(client, schema.input.parse({ sessionId: 's/1', pageSize: 2, pageToken: 'p2' })),
  );
  const third = schema.output.parse(
    await handler(client, schema.input.parse({ sessionId: 's/1', pageToken: 'p3' })),
  );
  expect(calls).toStrictEqual([
    { method: 'GET', url, params: { sessionId: 's/1', pageSize: 2 } },
    { method: 'GET', url, params: { sessionId: 's/1', pageSize: 2, pageToken: 'p2' } },
    { method: 'GET', url, params: { sessionId: 's/1', pageToken: 'p3' } },
  ]);
  expect(first).toEqual({ mediaItems: [plate, scan], nextPageToken: 'p2' });
  expect(second).toEqual({ mediaItems: [], nextPageToken: 'p3' });
  expect(third).toEqual({ mediaItems: [clip] });
  expect(first.mediaItems[0]?.mediaFile?.baseUrl).toBe(plate.mediaFile.baseUrl);
});

it('lists an item without camera data and leaves unspecified or unknown enums absent', async () => {
  const { client } = stub([
    {
      mediaItems: [
        { id: 'bare-4', type: 'TYPE_UNSPECIFIED' },
        {
          ...clip,
          type: 'HOLOGRAM',
          unknownField: true,
          mediaFile: {
            ...clip.mediaFile,
            mediaFileMetadata: { videoMetadata: { processingStatus: 'UNSPECIFIED' } },
          },
        },
      ],
    },
  ]);
  const result = schema.output.parse(await handler(client, { sessionId: 's1' }));
  expect(result).toEqual({
    mediaItems: [
      { id: 'bare-4' },
      {
        id: clip.id,
        createTime: clip.createTime,
        mediaFile: { ...clip.mediaFile, mediaFileMetadata: { videoMetadata: {} } },
      },
    ],
  });
});

it('sends the session and paging arguments as query parameters', async () => {
  const client = new OAuth2Client();
  client.setCredentials({ access_token: 'fake', refresh_token: 'fake' });
  const requests: string[] = [];
  client.transporter.defaults.fetchImplementation = async (target) => {
    requests.push(String(target));
    return Response.json({ mediaItems: [scan] });
  };
  const result = await handler(client, { sessionId: 's/1', pageSize: 2, pageToken: 'p2' });
  expect(requests).toEqual([`${url}?sessionId=s%2F1&pageSize=2&pageToken=p2`]);
  expect(schema.output.parse(result)).toEqual({ mediaItems: [scan] });
});

it('surfaces a session that is not ready without retrying', async () => {
  let calls = 0;
  const client = {
    request: async () => {
      calls++;
      throw new Error('FAILED_PRECONDITION');
    },
  } as unknown as PhotosClient;
  await expect(handler(client, { sessionId: 's1' })).rejects.toThrow('FAILED_PRECONDITION');
  expect(calls).toBe(1);
});

it('exposes only the session and paging arguments, with no library search filters', () => {
  expect(Object.keys(schema.input.shape)).toEqual(['sessionId', 'pageSize', 'pageToken']);
  for (const extra of [
    { albumId: 'a1' },
    { filters: { dateFilter: { dates: [{ year: 2026 }] } } },
    { filters: { mediaTypeFilter: { mediaTypes: ['PHOTO'] } } },
    { filters: { contentFilter: { includedContentCategories: ['DOCUMENTS'] } } },
  ]) {
    expect(schema.input.safeParse({ sessionId: 's1', ...extra }).success).toBe(false);
  }
  for (const pageSize of [0, 101, 1.5]) {
    expect(schema.input.safeParse({ sessionId: 's1', pageSize }).success).toBe(false);
  }
  expect(schema.input.safeParse({}).success).toBe(false);
});
