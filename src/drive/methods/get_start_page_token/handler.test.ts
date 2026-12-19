import { describe, expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params?: drive_v3.Params$Resource$Changes$Getstartpagetoken };

function fakeDrive(captured: Captured, data: drive_v3.Schema$StartPageToken): drive_v3.Drive {
  return {
    changes: {
      getStartPageToken: async (params: drive_v3.Params$Resource$Changes$Getstartpagetoken) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as drive_v3.Drive;
}

describe('get_start_page_token', () => {
  it("returns the user's starting page token", async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeDrive(captured, { kind: 'drive#startPageToken', startPageToken: '4821' }),
      schema.input.parse({}),
    );
    expect(captured.params).toEqual({ supportsAllDrives: true, fields: 'startPageToken' });
    expect(result).toEqual({ startPageToken: '4821' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it("returns a shared drive's starting page token", async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeDrive(captured, { startPageToken: '77' }),
      schema.input.parse({ driveId: 'D1' }),
    );
    expect(captured.params).toEqual({
      driveId: 'D1',
      supportsAllDrives: true,
      fields: 'startPageToken',
    });
    expect(result).toEqual({ startPageToken: '77' });
  });

  it('omits a token Drive did not send', async () => {
    for (const data of [{}, { startPageToken: null }]) {
      const result = await handler(fakeDrive({}, data), {});
      expect(JSON.parse(JSON.stringify(result))).toEqual({});
      expect(() => schema.output.parse(result)).not.toThrow();
    }
  });

  it('rejects unknown input keys', () => {
    expect(() => schema.input.parse({ pageToken: '1' })).toThrow();
  });
});
