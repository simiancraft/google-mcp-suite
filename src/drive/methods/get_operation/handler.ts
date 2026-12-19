import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { settleDownload } from '../../lib/download.js';
import { saveDestination } from '../../lib/save.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  // Check the destination before calling Drive: a refused path fails without
  // a network round trip. The resolved path is the one written and returned.
  const destination = await saveDestination(args.savePath);
  const { data } = await drive.operations.get({ name: args.name });
  return settleDownload(drive, data, destination);
}
