import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import {
  projectSharedDriveMetadata,
  SHARED_DRIVE_METADATA_FIELDS,
} from '../../lib/shared-drive.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await drive.drives.list(
    forGoogle({
      pageSize: args.pageSize,
      pageToken: args.pageToken,
      q: args.query,
      fields: `nextPageToken,drives(${SHARED_DRIVE_METADATA_FIELDS})`,
    }),
  );
  return {
    sharedDrives: (data.drives ?? []).map(projectSharedDriveMetadata),
    nextPageToken: data.nextPageToken ?? undefined,
  };
}
