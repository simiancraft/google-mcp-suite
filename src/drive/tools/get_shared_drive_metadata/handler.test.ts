import { describe, expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { get_shared_drive_metadata as tool } from './index.js';
import { schema } from './schema.js';

type Captured = { params?: drive_v3.Params$Resource$Drives$Get };

function fakeDrive(captured: Captured, data: drive_v3.Schema$Drive): drive_v3.Drive {
  return {
    drives: {
      get: async (params: drive_v3.Params$Resource$Drives$Get) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as drive_v3.Drive;
}

const fields =
  'id,name,createdTime,hidden,capabilities(canAddChildren,canDownload),' +
  'restrictions(domainUsersOnly,driveMembersOnly,copyRequiresWriterPermission,sharingFoldersRequiresOrganizerPermission)';

describe('get_shared_drive_metadata', () => {
  it('matches the GA reference and hints', () => {
    expect(tool.source).toBe(
      'https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/get_shared_drive_metadata',
    );
    expect(tool.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
  });
  it('gets metadata by sharedDriveId and excludes REST-only fields', async () => {
    const captured: Captured = {};
    const createdTime = '2026-12-01T00:00:00Z';
    const drive = fakeDrive(captured, {
      id: 'D1',
      name: 'Marketing',
      createdTime,
      hidden: false,
      themeId: 'theme',
      capabilities: { canAddChildren: true, canDownload: false },
      restrictions: {
        adminManagedRestrictions: true,
        driveMembersOnly: false,
        domainUsersOnly: true,
        copyRequiresWriterPermission: false,
        sharingFoldersRequiresOrganizerPermission: true,
      },
    });
    const result = await tool.handler(drive, schema.input.parse({ sharedDriveId: 'D1' }));
    expect(captured.params).toStrictEqual({ driveId: 'D1', fields });
    expect(result).toEqual({
      id: 'D1',
      name: 'Marketing',
      createTime: createdTime,
      hidden: false,
      capabilities: { canAddChildren: true, canDownloadFiles: false },
      restrictions: {
        driveMembersOnly: false,
        domainUsersOnly: true,
        copyRequiresWriterPermission: false,
        sharingFoldersRequiresOrganizerPermission: true,
      },
    });
    expect(schema.output.parse(result)).toEqual(result);
    expect(schema.input.safeParse({ driveId: 'D1' }).success).toBe(false);
  });

  it('omits missing capabilities and restrictions', async () => {
    const result = await tool.handler(fakeDrive({}, { id: 'D2', name: null }), {
      sharedDriveId: 'D2',
    });
    expect(schema.output.parse(result)).toEqual({ id: 'D2' });
  });
});
