import { expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { PERMISSION_FIELDS } from '../../lib/file.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

it('update_permission sends the expected parameters and returns the documented shape', async () => {
  let captured: drive_v3.Params$Resource$Permissions$Update | undefined;
  const drive = {
    permissions: {
      update: async (params: drive_v3.Params$Resource$Permissions$Update) => {
        captured = params;
        return { data: { id: 'P', role: 'owner', pendingOwner: false } };
      },
    },
  } as unknown as drive_v3.Drive;
  const result = await handler(
    drive,
    schema.input.parse({
      fileId: 'F',
      permissionId: 'P',
      transferOwnership: true,
      removeExpiration: true,
      role: 'owner',
    }),
  );
  expect(captured).toEqual({
    fileId: 'F',
    permissionId: 'P',
    transferOwnership: true,
    removeExpiration: true,
    supportsAllDrives: true,
    requestBody: { role: 'owner' },
    fields: PERMISSION_FIELDS,
  });
  expect(schema.output.parse(result)).toEqual({ id: 'P', role: 'owner', pendingOwner: false });
});
