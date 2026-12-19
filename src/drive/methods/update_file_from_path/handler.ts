import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { isGoogleNative } from '../../lib/content.js';
import { METHOD_FILE_FIELDS, projectFile } from '../../lib/file.js';
import { FILES_UPLOAD_URL, resumableUpload } from '../../lib/upload.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  // A read: nothing in Drive changes until the upload below, which checks the path first.
  const { data: file } = await drive.files.get({
    fileId: args.fileId,
    fields: 'mimeType',
    supportsAllDrives: true,
  });
  if (!file.mimeType || isGoogleNative(file.mimeType)) {
    throw new Error('update_file_from_path requires an existing blob file.');
  }

  const data = await resumableUpload(drive, {
    method: 'PATCH',
    url: `${FILES_UPLOAD_URL}/${encodeURIComponent(args.fileId)}`,
    params: { fields: METHOD_FILE_FIELDS, supportsAllDrives: true },
    // No metadata changes: the session request patches nothing but the content.
    metadata: {},
    path: args.path,
    mimeType: args.mimeType ?? file.mimeType,
  });
  return projectFile(data);
}
