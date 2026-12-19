import { expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { PERMISSION_FIELDS } from '../../lib/file.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

it('list_permissions sends the expected parameters and returns the documented shape', async () => {
  let captured: drive_v3.Params$Resource$Permissions$List | undefined;
  const drive = {
    permissions: {
      list: async (params: drive_v3.Params$Resource$Permissions$List) => {
        captured = params;
        return {
          data: {
            permissions: [{ id: 'P', role: 'reader', pendingOwner: false }],
            nextPageToken: 'more',
          },
        };
      },
    },
  } as unknown as drive_v3.Drive;
  const result = await handler(
    drive,
    schema.input.parse({
      fileId: 'F',
      pageSize: 2,
      pageToken: 'start',
      includePermissionsForView: 'published',
    }),
  );
  expect(captured).toEqual({
    fileId: 'F',
    pageSize: 2,
    pageToken: 'start',
    includePermissionsForView: 'published',
    supportsAllDrives: true,
    fields: `nextPageToken,permissions(${PERMISSION_FIELDS})`,
  });
  expect(schema.output.parse(result)).toEqual({
    permissions: [{ id: 'P', role: 'reader', pendingOwner: false }],
    nextPageToken: 'more',
  });
});
it('returns an empty final page', async () => {
  const drive = { permissions: { list: async () => ({ data: {} }) } } as unknown as drive_v3.Drive;
  expect(schema.output.parse(await handler(drive, { fileId: 'F' }))).toEqual({ permissions: [] });
});
