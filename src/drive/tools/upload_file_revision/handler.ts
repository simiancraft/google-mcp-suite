import { Readable } from 'node:stream';
import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { assertWithinCap, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { isGoogleNative, MEDIA_DEFERRAL } from '../../lib/content.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { fileId, contentMimeType, textContent, base64Content, etag } = args;
  const bytes =
    textContent !== undefined
      ? Buffer.from(textContent)
      : Buffer.from(base64Content ?? '', 'base64');
  assertWithinCap(bytes.byteLength, {
    limit: MAX_DOWNLOAD_BYTES,
    subject: 'Revision content',
    action: 'revision uploads',
    deferral: MEDIA_DEFERRAL,
  });

  const { data: file } = await drive.files.get({
    fileId,
    fields: 'mimeType',
    supportsAllDrives: true,
  });
  if (!file.mimeType || isGoogleNative(file.mimeType)) {
    throw new Error('upload_file_revision requires an existing blob file.');
  }

  // A stream keeps even a zero-byte replacement on the media upload path.
  const params = {
    fileId,
    supportsAllDrives: true,
    fields: 'headRevisionId,capabilities(canDownload)',
    media: { mimeType: contentMimeType, body: Readable.from(bytes) },
  };
  const { data, headers } =
    etag === undefined
      ? await drive.files.update(params)
      : await drive.files.update(params, { headers: { 'If-Match': etag } });
  const id = data.headRevisionId;
  if (!id) throw new Error('Drive accepted the upload but returned no head revision ID.');

  const { data: revision } = await drive.revisions
    .get({
      fileId,
      revisionId: id,
      fields: 'mimeType,modifiedTime,lastModifyingUser(displayName),keepForever',
    })
    .catch((cause: unknown) => {
      throw new Error(`Uploaded revision ${id}, but could not read its metadata.`, { cause });
    });
  return {
    id,
    mimeType: revision.mimeType ?? undefined,
    modifiedTime: revision.modifiedTime ?? undefined,
    lastModifyingUserName: revision.lastModifyingUser?.displayName ?? undefined,
    pinned: revision.keepForever ?? undefined,
    canDownload: data.capabilities?.canDownload ?? undefined,
    fileEtag: headers instanceof Headers ? (headers.get('etag') ?? undefined) : headers.etag,
  };
}
