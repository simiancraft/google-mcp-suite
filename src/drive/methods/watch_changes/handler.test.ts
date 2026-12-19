import { describe, expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { handler } from './handler.js';
import { schema } from './schema.js';

function fakeDrive(data: drive_v3.Schema$Channel) {
  const calls: drive_v3.Params$Resource$Changes$Watch[] = [];
  const drive = {
    changes: {
      watch: async (params: drive_v3.Params$Resource$Changes$Watch) => {
        calls.push(params);
        return { data };
      },
    },
  } as unknown as drive_v3.Drive;
  return { drive, calls };
}

const channelId = '4ba78bf0-6a47-11e2-bcfd-0800200c9a77';
const address = 'https://hooks.example.com/drive/changes';
const pageToken = '8929';

describe('watch_changes', () => {
  it('sends the webhook channel as the body, apart from the page token and feed filters', async () => {
    const { drive, calls } = fakeDrive({
      kind: 'api#channel',
      id: channelId,
      resourceId: 'ret987df98743md8g',
      resourceUri: 'https://www.googleapis.com/drive/v3/changes',
      token: 'target=changes',
      expiration: '1426325213000',
    });
    const result = await handler(
      drive,
      schema.input.parse({
        pageToken,
        driveId: 'drive-1',
        includeRemoved: false,
        restrictToMyDrive: false,
        channelId,
        address,
        token: 'target=changes',
        expiration: '1426325213000',
      }),
    );
    expect(calls).toStrictEqual([
      {
        pageToken,
        driveId: 'drive-1',
        includeRemoved: false,
        restrictToMyDrive: false,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
        requestBody: {
          id: channelId,
          type: 'web_hook',
          address,
          token: 'target=changes',
          expiration: '1426325213000',
        },
      },
    ]);
    expect(schema.output.parse(result)).toStrictEqual({
      id: channelId,
      resourceId: 'ret987df98743md8g',
      resourceUri: 'https://www.googleapis.com/drive/v3/changes',
      token: 'target=changes',
      expiration: '1426325213000',
    });
  });

  it("watches the user's feed with only the page token and the required channel fields", async () => {
    const { drive, calls } = fakeDrive({ id: channelId, resourceId: 'ret987df98743md8g' });
    const result = await handler(drive, schema.input.parse({ pageToken, channelId, address }));
    expect(calls).toStrictEqual([
      {
        pageToken,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
        requestBody: { id: channelId, type: 'web_hook', address },
      },
    ]);
    expect(schema.output.parse(result)).toEqual({ id: channelId, resourceId: 'ret987df98743md8g' });
  });

  it('keeps the caller channel ID when the response omits its identifiers', async () => {
    const { drive } = fakeDrive({});
    const result = await handler(drive, { pageToken, channelId, address });
    expect(schema.output.parse(result)).toEqual({ id: channelId, resourceId: '' });
  });

  it('rejects an address that is not an HTTPS URL', () => {
    for (const bad of [
      'http://hooks.example.com/drive/changes',
      'hooks.example.com/drive/changes',
      'https:hooks.example.com',
      'https://',
      'ftp://hooks.example.com/drive/changes',
    ]) {
      const parsed = schema.input.safeParse({ pageToken, channelId, address: bad });
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues[0]?.path).toEqual(['address']);
      expect(parsed.error?.issues[0]?.message).toBe('address must be an HTTPS URL (https://...).');
    }
  });

  it('requires a page token, a channel ID, and an address, within the documented limits', () => {
    const ok = { pageToken, channelId, address };
    expect(schema.input.safeParse({ channelId, address }).success).toBe(false);
    expect(schema.input.safeParse({ pageToken, address }).success).toBe(false);
    expect(schema.input.safeParse({ pageToken, channelId }).success).toBe(false);
    expect(schema.input.safeParse({ ...ok, channelId: '' }).success).toBe(false);
    expect(schema.input.safeParse({ ...ok, channelId: 'c'.repeat(65) }).success).toBe(false);
    expect(schema.input.safeParse({ ...ok, token: 't'.repeat(257) }).success).toBe(false);
    expect(schema.input.safeParse({ ...ok, pageSize: 10 }).success).toBe(false);
    expect(
      schema.input.safeParse({ ...ok, channelId: 'c'.repeat(64), token: 't'.repeat(256) }).success,
    ).toBe(true);
  });

  it('takes the expiration as a Unix millisecond timestamp in digits', () => {
    const ok = { pageToken, channelId, address };
    for (const bad of ['', 'tomorrow', '2026-12-20T00:00:00Z', '-1', '1426325213000.5']) {
      const parsed = schema.input.safeParse({ ...ok, expiration: bad });
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues[0]?.path).toEqual(['expiration']);
    }
    expect(schema.input.safeParse({ ...ok, expiration: 1426325213000 }).success).toBe(false);
    expect(schema.input.safeParse({ ...ok, expiration: '1426325213000' }).success).toBe(true);
  });
});
