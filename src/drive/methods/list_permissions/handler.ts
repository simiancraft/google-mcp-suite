import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { PERMISSION_FIELDS, projectRestPermission } from '../../lib/file.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await drive.permissions.list(
    forGoogle({
      fileId: args.fileId,
      useDomainAdminAccess: args.useDomainAdminAccess,
      pageSize: args.pageSize,
      pageToken: args.pageToken,
      includePermissionsForView: args.includePermissionsForView,
      supportsAllDrives: true,
      fields: `nextPageToken,permissions(${PERMISSION_FIELDS})`,
    }),
  );
  return {
    permissions: (data.permissions ?? []).map(projectRestPermission),
    nextPageToken: data.nextPageToken ?? undefined,
  };
}
