import { expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';

import { handler } from './handler.js';
import { schema } from './schema.js';

it('delete_permission sends the expected parameters and returns the documented shape', async () => {
  let captured: drive_v3.Params$Resource$Permissions$Delete | undefined;
  const drive = {
    permissions: {
      delete: async (params: drive_v3.Params$Resource$Permissions$Delete) => {
        captured = params;
        return { data: {} };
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
  });
  expect(schema.output.parse(result)).toEqual({ fileId: 'F', permissionId: 'P' });
});
