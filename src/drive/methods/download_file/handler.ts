import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { settleDownload } from '../../lib/download.js';
import { saveDestination } from '../../lib/save.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  // Check the destination before calling Drive: a refused path starts no
  // operation. The resolved path is the one written and returned.
  const destination = await saveDestination(args.savePath);
  const { data } = await drive.files.download(
    forGoogle({ fileId: args.fileId, mimeType: args.mimeType, revisionId: args.revisionId }),
  );
  // Drive can answer with an operation that is already done; it is settled
  // here, since Drive may refuse to read a completed operation again.
  return settleDownload(drive, data, destination);
}
