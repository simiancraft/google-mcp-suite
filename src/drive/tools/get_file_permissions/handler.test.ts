import { describe, expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params: drive_v3.Params$Resource$Permissions$List[] };

function fakeDrive(captured: Captured, pages: drive_v3.Schema$PermissionList[]): drive_v3.Drive {
  let call = 0;
  return {
    permissions: {
      list: async (params: drive_v3.Params$Resource$Permissions$List) => {
        captured.params.push(params);
        const data = pages[call];
        call += 1;
        return { data };
      },
    },
  } as unknown as drive_v3.Drive;
}

describe('get_file_permissions', () => {
  it('walks every page and projects the permissions', async () => {
    const captured: Captured = { params: [] };
    const writer = {
      id: 'U1',
      role: 'writer',
      type: 'user',
      displayName: 'Ada',
      emailAddress: 'a@b.example',
      pendingOwner: true,
    } as const;
    const reader = {
      id: 'G1',
      role: 'reader',
      type: 'group',
      view: 'metadata',
      expirationTime: '2027-01-02T03:04:05Z',
    } as const;
    const result = await handler(
      fakeDrive(captured, [
        {
          permissions: [writer],
          nextPageToken: 'P2',
        },
        { permissions: [{ ...reader, pendingOwner: false }] },
      ]),
      { fileId: 'F1' },
    );
    const request = {
      fileId: 'F1',
      fields:
        'nextPageToken,permissions(role,displayName,type,emailAddress,view,expirationTime,pendingOwner,id)',
      supportsAllDrives: true,
    };
    expect(captured.params).toEqual([request, { ...request, pageToken: 'P2' }]);
    expect(schema.output.parse(result)).toEqual({ permissions: [writer, reader] });
    expect(result.permissions[1]?.pendingOwner).toBeUndefined();
  });

  it('serves an empty grant list as an empty array', async () => {
    const captured: Captured = { params: [] };
    const result = await handler(fakeDrive(captured, [{}]), { fileId: 'F1' });
    expect(result).toEqual({ permissions: [] });
    expect(() => schema.output.parse(result)).not.toThrow();
  });
});
