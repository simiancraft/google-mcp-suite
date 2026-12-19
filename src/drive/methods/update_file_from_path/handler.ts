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
    // An empty file resource: the session request patches no metadata field.
    metadata: {},
    path: args.path,
    // The upload's content type. Drive sets the file's MIME type from it, so a given
    // mimeType can change it. Sending the current type when it is omitted keeps it,
    // unless that type is application/octet-stream: Drive does not apply that one, and
    // on a file that already has it Drive sets a type it detects from the new bytes when
    // it recognizes them (see COVERAGE.md).
    mimeType: args.mimeType ?? file.mimeType,
  });
  return projectFile(data);
}
