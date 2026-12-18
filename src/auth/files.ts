import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { type Config, loadConfig } from './config.js';

/**
 * The local file paths an operation may read or write: Gmail's compose
 * `attachments` and `download_attachment`'s `savePath`. Two rules:
 *
 * - The suite's credentials are never a target. The config directory (every
 *   token, the roster, the lock, `host.env`), the client secret, and the
 *   token override are refused, whatever path names them: symlinks are
 *   resolved first, and the same file or directory reached under another
 *   name (a hard link, a second mount) is matched by device and inode.
 * - With `GOOGLE_MCP_FILES_DIR` set, a path must resolve inside that
 *   directory, which must exist.
 *
 * Returns the resolved path; callers read or write that path, not the one
 * they were given, so the file checked is the file touched.
 */
export async function permittedFilePath(
  requested: string,
  config: Config = loadConfig(),
): Promise<string> {
  const target = await resolveReal(requested);
  const targetIds = await Promise.all(ancestors(target).map(identityOf));
  const credentials = [config.dir, config.clientSecretPath, config.tokenOverride];
  for (const credential of credentials) {
    if (credential === undefined) continue;
    const root = await resolveReal(credential);
    if (reaches(target, targetIds, root, await identityOf(root))) {
      throw new Error(
        `${requested} is refused: file paths may not reach the suite's credentials (${credential}).`,
      );
    }
  }
  if (config.filesDir !== undefined) {
    const root = await realpath(config.filesDir).catch(() => undefined);
    if (root === undefined) {
      throw new Error(
        `${requested} is refused: GOOGLE_MCP_FILES_DIR (${config.filesDir}) does not exist.`,
      );
    }
    if (!reaches(target, targetIds, root, await identityOf(root))) {
      throw new Error(
        `${requested} is refused: it is outside GOOGLE_MCP_FILES_DIR (${config.filesDir}).`,
      );
    }
  }
  return target;
}

/**
 * `p` made absolute, with symlinks resolved as far as it exists; a missing
 * tail (a file or directories a write will create) is appended as written.
 * `path.resolve` has already removed `.` and `..`, so the tail holds plain
 * names. Errors other than a missing component propagate.
 */
async function resolveReal(p: string): Promise<string> {
  const absolute = path.resolve(p);
  try {
    return await realpath(absolute);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return path.join(await resolveReal(path.dirname(absolute)), path.basename(absolute));
  }
}

/** `p` and each directory above it, up to the filesystem root. */
function ancestors(p: string): string[] {
  const parent = path.dirname(p);
  return parent === p ? [p] : [p, ...ancestors(parent)];
}

type Identity = { dev: bigint; ino: bigint };

/** Device and inode of an existing path; undefined when it does not exist or cannot be read. */
async function identityOf(p: string): Promise<Identity | undefined> {
  try {
    const stats = await stat(p, { bigint: true });
    return { dev: stats.dev, ino: stats.ino };
  } catch {
    return undefined;
  }
}

/**
 * Whether `target` is `root` or lies inside it: by resolved path, or by an
 * ancestor of `target` (itself included) that is the same file as `root`.
 */
function reaches(
  target: string,
  targetIds: (Identity | undefined)[],
  root: string,
  rootId: Identity | undefined,
): boolean {
  const relative = path.relative(root, target);
  const inside =
    relative === '' ||
    (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
  return (
    inside ||
    (rootId !== undefined &&
      targetIds.some((id) => id !== undefined && id.dev === rootId.dev && id.ino === rootId.ino))
  );
}
