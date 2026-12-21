import { constants } from 'node:fs';
import { type FileHandle, open } from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { permittedFilePath } from '../../../auth/files.js';
import { assertWithinCap, capLabel, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { MAX_MEDIA_BYTES } from '../../lib/limits.js';
import type { schema } from './schema.js';

const fileCap = {
  limit: MAX_MEDIA_BYTES,
  subject: 'Attachment file',
  action: 'attachment file uploads',
};

/**
 * Read-only, and without waiting: a blocking open of a FIFO does not return
 * until a writer connects, so the regular-file check would never run. The
 * flag changes nothing about reading a regular file. Where Node defines no
 * such flag, as on Windows, the open is as it was.
 */
const OPEN_FLAGS = constants.O_RDONLY | (constants.O_NONBLOCK ?? 0);

/** The size of one piece of a file read. */
const PIECE_BYTES = 1024 * 1024;

/**
 * The file's bytes from its current position, in pieces. The size check
 * before this is not a bound on its own: a file can grow after it. So the
 * read asks for, and allocates, no more than one byte past the limit, the
 * byte that shows the file grew over it, and refuses there.
 */
async function readWithinLimit(file: FileHandle, path: string): Promise<Buffer[]> {
  const pieces: Buffer[] = [];
  for (let total = 0; total <= MAX_MEDIA_BYTES; total += PIECE_BYTES) {
    const piece = Buffer.allocUnsafe(Math.min(PIECE_BYTES, MAX_MEDIA_BYTES + 1 - total));
    let filled = 0;
    while (filled < piece.length) {
      const { bytesRead } = await file.read(piece, filled, piece.length - filled, null);
      if (bytesRead === 0) return [...pieces, piece.subarray(0, filled)];
      filled += bytesRead;
    }
    pieces.push(piece);
  }
  throw new Error(
    `Attachment file ${path} grew past ${capLabel(MAX_MEDIA_BYTES)} while it was read; ` +
      'this server caps attachment file uploads at that size.',
  );
}

/**
 * The bytes to upload, bounded before they are held: `base64Content` by its
 * decoded length, and `path` by the size of the file opened at the path
 * `permittedFilePath` resolves (never the suite's credentials; inside
 * `GOOGLE_MCP_FILES_DIR` when set), which must be a regular file, and then by
 * the read itself. The file is read only; nothing is written or left behind.
 */
async function mediaBytes({
  base64Content,
  path,
}: z.infer<typeof schema.input>): Promise<Buffer[]> {
  if (path === undefined) {
    if (base64Content === undefined)
      throw new Error('Supply exactly one of base64Content or path.');
    assertWithinCap(Buffer.byteLength(base64Content, 'base64'), {
      limit: MAX_DOWNLOAD_BYTES,
      subject: 'Attachment content',
      action: 'base64 uploads',
    });
    return [Buffer.from(base64Content, 'base64')];
  }
  const file = await open(await permittedFilePath(path), OPEN_FLAGS);
  try {
    const stats = await file.stat();
    if (!stats.isFile()) throw new Error(`Attachment path ${path} is not a regular file.`);
    assertWithinCap(stats.size, fileCap);
    return await readWithinLimit(file, path);
  } finally {
    await file.close();
  }
}

export async function handler(
  chat: chat_v1.Chat,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  // Check and read the bytes before calling Chat: a refused path or an
  // oversized payload fails without a network round trip.
  const bytes = await mediaBytes(args);
  const { data } = await chat.media.upload({
    parent: args.parent,
    requestBody: { filename: args.filename },
    // A stream keeps even a zero-byte file on the media upload path.
    media: { mimeType: args.mimeType ?? 'application/octet-stream', body: Readable.from(bytes) },
  });
  const ref = data.attachmentDataRef;
  return {
    attachmentDataRef: ref
      ? {
          resourceName: ref.resourceName ?? undefined,
          attachmentUploadToken: ref.attachmentUploadToken ?? undefined,
        }
      : undefined,
  };
}
