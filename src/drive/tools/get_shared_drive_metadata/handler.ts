import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import {
  projectSharedDriveMetadata,
  SHARED_DRIVE_METADATA_FIELDS,
} from '../../lib/shared-drive.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await drive.drives.get({
    driveId: args.sharedDriveId,
    fields: SHARED_DRIVE_METADATA_FIELDS,
  });
  return projectSharedDriveMetadata(data);
}
