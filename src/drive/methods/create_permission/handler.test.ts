import { expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { PERMISSION_FIELDS } from '../../lib/file.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

it('create_permission sends the expected parameters and returns the documented shape', async () => {
  let captured: drive_v3.Params$Resource$Permissions$Create | undefined;
  const drive = {
    permissions: {
      create: async (params: drive_v3.Params$Resource$Permissions$Create) => {
        captured = params;
        return { data: { id: 'P', role: 'reader', pendingOwner: false } };
      },
    },
  } as unknown as drive_v3.Drive;
  const result = await handler(
    drive,
    schema.input.parse({
      fileId: 'F',
      sendNotificationEmail: false,
      type: 'user',
      emailAddress: 'a@example.org',
      role: 'reader',
    }),
  );
  expect(captured).toEqual({
    fileId: 'F',
    sendNotificationEmail: false,
    supportsAllDrives: true,
    requestBody: { type: 'user', emailAddress: 'a@example.org', role: 'reader' },
    fields: PERMISSION_FIELDS,
  });
  expect(schema.output.parse(result)).toEqual({ id: 'P', role: 'reader', pendingOwner: false });
});

it('passes ownership and notification options separately from the new owner grant', async () => {
  let captured: drive_v3.Params$Resource$Permissions$Create | undefined;
  const drive = {
    permissions: {
      create: async (params: drive_v3.Params$Resource$Permissions$Create) => {
        captured = params;
        return { data: { id: 'P', role: 'owner' } };
      },
    },
  } as unknown as drive_v3.Drive;
  const result = await handler(
    drive,
    schema.input.parse({
      fileId: 'F',
      type: 'user',
      emailAddress: 'owner@example.org',
      role: 'owner',
      transferOwnership: true,
      moveToNewOwnersRoot: false,
      emailMessage: 'You now own this file.',
    }),
  );
  expect(captured).toStrictEqual({
    fileId: 'F',
    transferOwnership: true,
    moveToNewOwnersRoot: false,
    emailMessage: 'You now own this file.',
    supportsAllDrives: true,
    requestBody: { type: 'user', emailAddress: 'owner@example.org', role: 'owner' },
    fields: PERMISSION_FIELDS,
  });
  expect(schema.output.parse(result)).toEqual({ id: 'P', role: 'owner' });
});
