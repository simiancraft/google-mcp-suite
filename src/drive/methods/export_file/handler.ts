import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { saveContent, saveDestination } from '../../lib/save.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  // Check the destination before calling Drive: a refused path fails without
  // a network round trip. The resolved path is the one written and returned.
  const destination = await saveDestination(args.savePath);
  // No suite cap applies: the bytes stream to disk, never into a JSON string,
  // and Drive's own export limit (10 MB) refuses anything larger.
  const { data } = await drive.files.export(
    { fileId: args.fileId, mimeType: args.mimeType },
    { responseType: 'stream' },
  );
  return saveContent(destination, data, args.mimeType);
}
