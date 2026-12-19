import { expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { PERMISSION_FIELDS } from '../../lib/file.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

it('get_permission sends the expected parameters and returns the documented shape', async () => {
  let captured: drive_v3.Params$Resource$Permissions$Get | undefined;
  const drive = {
    permissions: {
      get: async (params: drive_v3.Params$Resource$Permissions$Get) => {
        captured = params;
        return { data: { id: 'P', role: 'reader', pendingOwner: false } };
      },
    },
  } as unknown as drive_v3.Drive;
  const result = await handler(
    drive,
    schema.input.parse({ fileId: 'F', permissionId: 'P', useDomainAdminAccess: true }),
  );
  expect(captured).toEqual({
    fileId: 'F',
    permissionId: 'P',
    useDomainAdminAccess: true,
    supportsAllDrives: true,
    fields: PERMISSION_FIELDS,
  });
  expect(schema.output.parse(result)).toEqual({ id: 'P', role: 'reader', pendingOwner: false });
});
