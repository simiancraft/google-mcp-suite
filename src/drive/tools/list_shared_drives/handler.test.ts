import { describe, expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { methods } from '../../methods/registry.js';
import { tools } from '../registry.js';
import { list_shared_drives as tool } from './index.js';
import { schema } from './schema.js';

type Captured = { params?: drive_v3.Params$Resource$Drives$List };

function fakeDrive(captured: Captured, data: drive_v3.Schema$DriveList): drive_v3.Drive {
  return {
    drives: {
      list: async (params: drive_v3.Params$Resource$Drives$List) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as drive_v3.Drive;
}

const fields =
  'id,name,createdTime,hidden,capabilities(canAddChildren,canDownload),' +
  'restrictions(domainUsersOnly,driveMembersOnly,copyRequiresWriterPermission,sharingFoldersRequiresOrganizerPermission)';

describe('list_shared_drives', () => {
  it('matches the GA reference and hints', () => {
    expect(tool.source).toBe(
      'https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/list_shared_drives',
    );
    expect(tool.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
  });
  it('translates the query and returns a page of GA metadata', async () => {
    const captured: Captured = {};
    const query = "name contains 'Mark'";
    const drive = fakeDrive(captured, {
      drives: [{ id: 'D1', name: 'Marketing', capabilities: { canDownload: true } }],
      nextPageToken: 'NEXT',
    });
    const result = await tool.handler(
      drive,
      schema.input.parse({ query, pageSize: 5, pageToken: 'PAGE' }),
    );
    expect(captured.params).toStrictEqual({
      q: query,
      pageSize: 5,
      pageToken: 'PAGE',
      fields: `nextPageToken,drives(${fields})`,
    });
    expect(schema.output.parse(result)).toEqual({
      sharedDrives: [{ id: 'D1', name: 'Marketing', capabilities: { canDownloadFiles: true } }],
      nextPageToken: 'NEXT',
    });
  });

  it('handles an empty final page', async () => {
    const result = await tool.handler(fakeDrive({}, {}), {});
    expect(schema.output.parse(result)).toEqual({ sharedDrives: [] });
  });

  it('leaves the REST list public until the joint switch', () => {
    expect(tools).not.toHaveProperty('list_shared_drives');
    const args = { q: "name = 'Marketing'", useDomainAdminAccess: true };
    expect(methods.list_shared_drives.schema.input.parse(args)).toEqual(args);
    expect(schema.input.safeParse({ q: args.q }).success).toBe(false);
    expect(schema.input.safeParse({ useDomainAdminAccess: true }).success).toBe(false);
  });
});
