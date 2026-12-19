import { basename } from 'node:path';
import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { METHOD_FILE_FIELDS, projectFile } from '../../lib/file.js';
import { FILES_UPLOAD_URL, resumableUpload } from '../../lib/upload.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const data = await resumableUpload(drive, {
    method: 'POST',
    url: FILES_UPLOAD_URL,
    params: { fields: METHOD_FILE_FIELDS, supportsAllDrives: true },
    metadata: forGoogle({
      name: args.name ?? basename(args.path),
      parents: args.parents,
      description: args.description,
    }),
    path: args.path,
    mimeType: args.mimeType,
  });
  return projectFile(data);
}
