import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';

import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  await drive.permissions.delete(
    forGoogle({
      fileId: args.fileId,
      permissionId: args.permissionId,
      useDomainAdminAccess: args.useDomainAdminAccess,
      supportsAllDrives: true,
    }),
  );
  return { fileId: args.fileId, permissionId: args.permissionId };
}
