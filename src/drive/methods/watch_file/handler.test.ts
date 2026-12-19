import { describe, expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { handler } from './handler.js';
import { schema } from './schema.js';

function fakeDrive(data: drive_v3.Schema$Channel) {
  const calls: drive_v3.Params$Resource$Files$Watch[] = [];
  const drive = {
    files: {
      watch: async (params: drive_v3.Params$Resource$Files$Watch) => {
        calls.push(params);
        return { data };
      },
    },
  } as unknown as drive_v3.Drive;
  return { drive, calls };
}

const channelId = '01234567-89ab-cdef-0123-456789abcdef';
const address = 'https://hooks.example.com/drive/files';
const fileId = 'o3hgv1538sdjfh';

describe('watch_file', () => {
  it('sends the webhook channel as the body, apart from the file ID', async () => {
    const { drive, calls } = fakeDrive({
      kind: 'api#channel',
      id: channelId,
      resourceId: 'ret08u3rv24htgh289g',
      resourceUri: 'https://www.googleapis.com/drive/v3/files/o3hgv1538sdjfh',
      token: 'target=file',
      expiration: '1426325213000',
    });
    const result = await handler(
      drive,
      schema.input.parse({
        fileId,
        channelId,
        address,
        token: 'target=file',
        expiration: '1426325213000',
      }),
    );
    expect(calls).toStrictEqual([
      {
        fileId,
        supportsAllDrives: true,
        requestBody: {
          id: channelId,
          type: 'web_hook',
          address,
          token: 'target=file',
          expiration: '1426325213000',
        },
      },
    ]);
    expect(schema.output.parse(result)).toStrictEqual({
      id: channelId,
      resourceId: 'ret08u3rv24htgh289g',
      resourceUri: 'https://www.googleapis.com/drive/v3/files/o3hgv1538sdjfh',
      token: 'target=file',
      expiration: '1426325213000',
    });
  });

  it('watches a file with only the required channel fields', async () => {
    const { drive, calls } = fakeDrive({ id: channelId, resourceId: 'ret08u3rv24htgh289g' });
    const result = await handler(drive, schema.input.parse({ fileId, channelId, address }));
    expect(calls).toStrictEqual([
      {
        fileId,
        supportsAllDrives: true,
        requestBody: { id: channelId, type: 'web_hook', address },
      },
    ]);
    expect(schema.output.parse(result)).toEqual({
      id: channelId,
      resourceId: 'ret08u3rv24htgh289g',
    });
  });

  it('keeps the caller channel ID when the response omits its identifiers', async () => {
    const { drive } = fakeDrive({});
    const result = await handler(drive, { fileId, channelId, address });
    expect(schema.output.parse(result)).toEqual({ id: channelId, resourceId: '' });
  });

  it('rejects an address that is not an HTTPS URL', () => {
    for (const bad of ['http://hooks.example.com/drive/files', 'hooks.example.com', 'https://']) {
      const parsed = schema.input.safeParse({ fileId, channelId, address: bad });
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues[0]?.path).toEqual(['address']);
      expect(parsed.error?.issues[0]?.message).toBe('address must be an HTTPS URL (https://...).');
    }
  });

  it('requires a file ID, a channel ID, and an address, within the documented limits', () => {
    const ok = { fileId, channelId, address };
    expect(schema.input.safeParse({ channelId, address }).success).toBe(false);
    expect(schema.input.safeParse({ fileId, address }).success).toBe(false);
    expect(schema.input.safeParse({ fileId, channelId }).success).toBe(false);
    expect(schema.input.safeParse({ ...ok, channelId: 'c'.repeat(65) }).success).toBe(false);
    expect(schema.input.safeParse({ ...ok, token: 't'.repeat(257) }).success).toBe(false);
    expect(schema.input.safeParse({ ...ok, expiration: 'tomorrow' }).success).toBe(false);
    expect(schema.input.safeParse({ ...ok, pageToken: '8929' }).success).toBe(false);
    expect(schema.input.safeParse({ ...ok, expiration: '1426325213000' }).success).toBe(true);
  });
});
