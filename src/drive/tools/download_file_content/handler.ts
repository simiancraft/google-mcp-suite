import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { assertWithinCap, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { isGoogleNative, LARGER_DOWNLOADS, mediaBuffer } from '../../lib/content.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data: meta } = await drive.files.get({
    fileId: args.fileId,
    fields: 'id,name,mimeType,size',
    supportsAllDrives: true,
  });
  const mimeType = meta.mimeType ?? '';

  let bytes: Buffer;
  let contentMime = mimeType;
  if (isGoogleNative(mimeType)) {
    if (args.revisionId !== undefined) {
      throw new Error('Drive files.export cannot select a revision of a Google native file.');
    }
    // Native exports stay uncapped on purpose: Google's own export limit
    // (about 10 MB) sits under the suite ceiling (src/lib/limits.ts).
    contentMime = args.exportMimeType ?? 'text/plain';
    const res = await drive.files.export(
      { fileId: args.fileId, mimeType: contentMime },
      { responseType: 'arraybuffer' },
    );
    bytes = mediaBuffer(res);
  } else {
    const revision =
      args.revisionId === undefined
        ? undefined
        : { fileId: args.fileId, revisionId: args.revisionId };
    const selected = revision
      ? (await drive.revisions.get({ ...revision, fields: 'mimeType,size' })).data
      : meta;
    contentMime = selected.mimeType ?? mimeType;
    assertWithinCap(selected.size, {
      limit: MAX_DOWNLOAD_BYTES,
      subject: 'File',
      action: 'base64 downloads',
      alternative: LARGER_DOWNLOADS,
    });
    const res = revision
      ? await drive.revisions.get({ ...revision, alt: 'media' }, { responseType: 'arraybuffer' })
      : await drive.files.get(
          { fileId: args.fileId, alt: 'media', supportsAllDrives: true },
          { responseType: 'arraybuffer' },
        );
    bytes = mediaBuffer(res);
    // Re-check what actually arrived: the metadata size is a separate earlier
    // call, absent on some blobs, and content can change between the two.
    assertWithinCap(bytes.byteLength, {
      limit: MAX_DOWNLOAD_BYTES,
      subject: 'File content',
      action: 'base64 downloads',
      alternative: LARGER_DOWNLOADS,
    });
  }

  return {
    id: meta.id ?? args.fileId,
    title: meta.name ?? undefined,
    mimeType: contentMime || undefined,
    content: bytes.toString('base64'),
  };
}
