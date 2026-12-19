import { describe, expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { handler } from './handler.js';
import { schema } from './schema.js';

function fakeDrive(data: unknown) {
  const calls: drive_v3.Params$Resource$Channels$Stop[] = [];
  const drive = {
    channels: {
      stop: async (params: drive_v3.Params$Resource$Channels$Stop) => {
        calls.push(params);
        return { data };
      },
    },
  } as unknown as drive_v3.Drive;
  return { drive, calls };
}

const channelId = '4ba78bf0-6a47-11e2-bcfd-0800200c9a66';
const resourceId = 'ret08u3rv24htgh289g';

describe('stop_channel', () => {
  it('sends the channel id and resource id as the body and confirms them on an empty response', async () => {
    for (const empty of [undefined, '', {}]) {
      const { drive, calls } = fakeDrive(empty);
      const result = await handler(drive, schema.input.parse({ channelId, resourceId }));
      expect(calls).toStrictEqual([{ requestBody: { id: channelId, resourceId } }]);
      expect(schema.output.parse(result)).toStrictEqual({ channelId, resourceId });
    }
  });

  it('requires both identifiers, non-empty', () => {
    expect(schema.input.safeParse({ channelId }).success).toBe(false);
    expect(schema.input.safeParse({ resourceId }).success).toBe(false);
    expect(schema.input.safeParse({ channelId, resourceId: '' }).success).toBe(false);
    expect(schema.input.safeParse({ channelId: '', resourceId }).success).toBe(false);
  });
});
