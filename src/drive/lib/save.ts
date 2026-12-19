import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { lstat, mkdir, rename, rm } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { permittedFilePath } from '../../auth/files.js';
import { errorMessage } from '../../lib/utils/error.js';
import type { SavedFile } from '../entities/SavedFile.js';

/**
 * The local destination for Drive content too large, or too binary, for the
 * JSON wire (the COVERAGE.md local file destinations section): the caller
 * names a `savePath`, the server streams the bytes there, and the result is
 * a `SavedFile` receipt. Gmail's `download_attachment` set the contract;
 * this is the streaming form of it.
 */

/** The `savePath` input every operation that writes a local file shares. */
export const savePath = z
  .string()
  .min(1)
  .refine(isAbsolute, 'must be an absolute path')
  .describe(
    'Absolute filesystem path, as this server process sees it (e.g. a WSL /mnt/... path), ' +
      'to write the content to. Parent directories are created if missing, and a file ' +
      'already at the path is replaced, but only once the whole content is written. ' +
      "Paths inside the suite's config directory are refused, and with GOOGLE_MCP_FILES_DIR set, " +
      'the path must be inside that directory.',
  );

/**
 * The path a `savePath` resolves to, checked by the shared guard, for
 * `saveContent` to write. Call it before contacting Drive, so a refused
 * destination fails without a network round trip. A directory is refused
 * here as well: the content replaces a file, never a directory.
 */
export async function saveDestination(requested: string): Promise<string> {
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
 * Streams `content` to `destination` (a `saveDestination` result) and
 * returns the receipt. The bytes go to a new file beside the destination,
 * which is renamed over it once the stream ends, so the destination holds
 * either what it held before or the whole content. When the stream or the
 * write fails, the new file is removed and the error says the destination
 * is as it was. The rename replaces a symlink placed at the destination
 * after the check; it does not write through it.
 */
export async function saveContent(
  destination: string,
  content: Readable,
  mimeType: string,
): Promise<SavedFile> {
  const directory = dirname(destination);
  const partial = join(directory, `.google-mcp-${randomUUID()}.part`);
  // Nothing listens to `content` until the pipeline starts, and Node ends the
  // process on an 'error' event nobody hears. A source that fails while the
  // directory is made (a connection dropped before the first byte) is held
  // here and thrown once `mkdir` settles.
  let early: { error: unknown } | undefined;
  content.once('error', (error: unknown) => {
    early = { error };
  });
  try {
    await mkdir(directory, { recursive: true });
    if (early) throw early.error;
    // 'wx': the open fails if anything, a symlink included, already has the name.
    const file = createWriteStream(partial, { flags: 'wx' });
    await pipeline(content, file);
    await rename(partial, destination);
    return { path: destination, mimeType, size: file.bytesWritten };
  } catch (error) {
    content.destroy();
    // A removal that fails (the directory never existed) must not replace the
    // error that brought the transfer down.
    await rm(partial, { force: true }).catch(() => undefined);
    throw new Error(
      `Saving to ${destination} failed, and that path is as it was: ${errorMessage(error)}`,
      { cause: error },
    );
  }
}
