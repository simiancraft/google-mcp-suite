import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await drive.changes.getStartPageToken(
    forGoogle({
      driveId: args.driveId,
      supportsAllDrives: true,
      fields: 'startPageToken',
    }),
  );
  return { startPageToken: data.startPageToken ?? undefined };
}
