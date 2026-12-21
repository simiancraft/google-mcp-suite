import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { lstat, mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { permittedFilePath } from '../../../auth/files.js';
import { assertWithinCap, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { errorMessage } from '../../../lib/utils/error.js';
import { MAX_MEDIA_BYTES } from '../../lib/limits.js';
import type { schema } from './schema.js';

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
 * The path a `savePath` resolves to, checked by the shared guard. A directory
 * is refused here as well: the media replaces a file, never a directory.
 */
async function saveDestination(requested: string): Promise<string> {
  const destination = await permittedFilePath(requested);
  // The guard has just read this path's status, so a failure here means only
  // that nothing is there yet. The path names no symlink, hence `lstat`.
  const existing = await lstat(destination).catch(() => undefined);
  if (existing?.isDirectory()) {
    throw new Error(`${requested} is refused: it is a directory, and savePath must name a file.`);
  }
  return destination;
}

/**
 * Streams `body` to `destination` (a `saveDestination` result) and returns
 * the bytes written: the completion rule of Drive's `saveContent`, bounded.
 * The bytes go to a new file beside the destination, which is renamed over it
 * once the stream ends, so the destination holds either what it held before
 * or the whole media. When the stream fails, passes the cap, or cannot be
 * written, the new file is removed and the error says the destination is as
 * it was. The rename replaces a symlink placed at the destination after the
 * check; it does not write through it.
 */
async function saveMedia(destination: string, body: Readable): Promise<number> {
  const directory = dirname(destination);
  const partial = join(directory, `.google-mcp-${randomUUID()}.part`);
  // Nothing listens to `body` until the pipeline starts, and Node ends the
  // process on an 'error' event nobody hears. A response that fails while the
  // directory is made (a connection dropped before the first byte) is held
  // here and thrown once `mkdir` settles.
  let early: { error: unknown } | undefined;
  body.once('error', (error: unknown) => {
    early = { error };
  });
  try {
    await mkdir(directory, { recursive: true });
    if (early) throw early.error;
    // 'wx': the open fails if anything, a symlink included, already has the name.
    const file = createWriteStream(partial, { flags: 'wx' });
    await pipeline(bounded(body, MAX_MEDIA_BYTES, 'file downloads'), file);
    await rename(partial, destination);
    return file.bytesWritten;
  } catch (error) {
    body.destroy();
    // A removal that fails (the directory never existed) must not replace the
    // error that brought the transfer down.
    await rm(partial, { force: true }).catch(() => undefined);
    throw new Error(
      `Saving to ${destination} failed, and that path is as it was: ${errorMessage(error)}`,
      { cause: error },
    );
  }
}

export async function handler(
  chat: chat_v1.Chat,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  // Check the destination before calling Chat: a refused path fails without
  // a network round trip. The resolved path is the one written and returned.
  const destination =
    args.savePath === undefined ? undefined : await saveDestination(args.savePath);
  const { data: body } = await chat.media.download(
    { resourceName: args.resourceName, alt: 'media' },
    { responseType: 'stream' },
  );

  // Disk path: stream the bytes to the file, so a large attachment is never
  // buffered whole in memory or returned through the conversation as text.
  // Nothing on disk is touched until Chat has answered.
  if (destination !== undefined) {
    const size = await saveMedia(destination, body);
    return { resourceName: args.resourceName, size, path: destination };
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
