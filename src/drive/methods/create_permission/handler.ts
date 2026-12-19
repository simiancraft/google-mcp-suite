import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { PERMISSION_FIELDS, projectRestPermission } from '../../lib/file.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await drive.permissions.create(
    forGoogle({
      fileId: args.fileId,
      useDomainAdminAccess: args.useDomainAdminAccess,
      sendNotificationEmail: args.sendNotificationEmail,
      emailMessage: args.emailMessage,
      moveToNewOwnersRoot: args.moveToNewOwnersRoot,
      transferOwnership: args.transferOwnership,
      supportsAllDrives: true,
      requestBody: forGoogle({
        type: args.type,
        emailAddress: args.emailAddress,
        domain: args.domain,
        role: args.role,
        allowFileDiscovery: args.allowFileDiscovery,
        expirationTime: args.expirationTime,
        pendingOwner: args.pendingOwner,
      }),
      fields: PERMISSION_FIELDS,
    }),
  );
  return projectRestPermission(data);
}
