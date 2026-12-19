import { constants } from 'node:fs';
import { mkdir, open, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { permittedFilePath } from '../../../auth/files.js';
import { assertWithinCap, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { MAX_MEDIA_BYTES } from '../../lib/limits.js';
import type { schema } from './schema.js';

/** `writeFile`'s default flags (`'w'`), refusing a symlink at the path itself. */
const WRITE_NO_FOLLOW =
  constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW;

/**
 * The response body, refused at the first chunk that carries it past `limit`.
 * Chat publishes no size for an attachment, so the bound is enforced on the
 * bytes as they arrive, and at most one chunk over the cap is ever held.
 */
async function* bounded(
  body: AsyncIterable<Buffer>,
  limit: number,
  action: string,
): AsyncGenerator<Buffer> {
  let size = 0;
  for await (const chunk of body) {
    size += chunk.length;
    assertWithinCap(size, { limit, subject: 'Media', action });
    yield chunk;
  }
}

/**
 * A write stream on `target`, creating parent directories. O_NOFOLLOW: a
 * symlink placed at the checked path after the check fails the open instead
 * of redirecting the write.
 */
async function openSink(target: string) {
  await mkdir(dirname(target), { recursive: true });
  return (await open(target, WRITE_NO_FOLLOW)).createWriteStream();
}

export async function handler(
  chat: chat_v1.Chat,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  // Check the destination before calling Chat: a refused path fails without
  // a network round trip. The resolved path is the one written and returned.
  const target = args.savePath === undefined ? undefined : await permittedFilePath(args.savePath);
  const { data: body } = await chat.media.download(
    { resourceName: args.resourceName, alt: 'media' },
    { responseType: 'stream' },
  );

  // Disk path: stream the bytes to the file, so a large attachment is never
  // buffered whole in memory or returned through the conversation as text.
  if (target !== undefined) {
    // The file is opened only once Chat has answered, so a rejected request
    // touches nothing on disk; a destination that cannot be opened releases
    // the response instead of leaving it unread.
    const sink = await openSink(target).catch((error: unknown) => {
      body.destroy();
      throw error;
    });
    try {
      await pipeline(bounded(body, MAX_MEDIA_BYTES, 'file downloads'), sink);
    } catch (error) {
      // Cleanup: a download that failed or passed the cap leaves no partial file.
      await rm(target, { force: true });
      throw error;
    }
    return { resourceName: args.resourceName, size: sink.bytesWritten, path: target };
  }

  const chunks: Buffer[] = [];
  for await (const chunk of bounded(body, MAX_DOWNLOAD_BYTES, 'base64 downloads')) {
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  return {
    resourceName: args.resourceName,
    size: bytes.byteLength,
    data: bytes.toString('base64'),
  };
}
