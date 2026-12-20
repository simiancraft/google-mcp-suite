import type { BigIntStats } from 'node:fs';
import { lstat, readdir, readlink } from 'node:fs/promises';
import path from 'node:path';
import { type Config, loadConfig } from './config.js';

/**
 * The local file paths an operation may read or write: the file entries in
 * the `attachments` of Gmail's `create_draft`, the
 * `path` of `insert_message` and `import_message`,
 * `download_attachment`'s `savePath`, the `path` Drive's
 * `create_file_from_path` and `update_file_from_path` upload, and the
 * `savePath` of Drive's `export_file`, `download_file`, and
 * `get_operation`. Two rules:
 *
 * - The suite's credentials are never a target. The config directory (every
 *   token, the roster, the lock, `host.env`), the client secret, and the
 *   token override are refused, whatever path names them: symlinks are
 *   resolved first (a dangling one to the file it would create), and the
 *   same file or directory reached under another name (a hard link, a
 *   second mount) is matched by device and inode.
 * - With `GOOGLE_MCP_FILES_DIR` set, a path must resolve inside that
 *   directory, which must exist and be a directory.
 *
 * Errors other than a missing path (EACCES, ENOTDIR, ELOOP) propagate as
 * they are, and nothing is permitted.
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
    if (reaches(target, targetIds, root, await identitiesWithin(root))) {
      throw new Error(
        `${requested} is refused: file paths may not reach the suite's credentials (${credential}).`,
      );
    }
  }
  if (config.filesDir !== undefined) {
    const root = await resolveReal(config.filesDir);
    const stats = await lstatIfExists(root);
    if (stats === undefined) {
      throw new Error(
        `${requested} is refused: GOOGLE_MCP_FILES_DIR (${config.filesDir}) does not exist.`,
      );
    }
    if (!stats.isDirectory()) {
      throw new Error(
        `${requested} is refused: GOOGLE_MCP_FILES_DIR (${config.filesDir}) is not a directory.`,
      );
    }
    if (!reaches(target, targetIds, root, new Set([identity(stats)]))) {
      throw new Error(
        `${requested} is refused: it is outside GOOGLE_MCP_FILES_DIR (${config.filesDir}).`,
      );
    }
  }
  return target;
}

/** Symlinks one resolution may follow before it fails as a loop; Linux's own limit. */
const MAX_SYMLINKS = 40;

/**
 * `p` made absolute and resolved one component at a time, so the result
 * names no symlink: an existing component that is a symlink is replaced by
 * its target, read relative to the directory holding it. A dangling symlink
 * is followed too, to the file a write through it would create. The first
 * missing component ends resolution, and the rest is appended as written.
 * `path.resolve` removes `.` and `..` lexically, in `p` and in each link
 * target. Following more than `MAX_SYMLINKS` links fails with ELOOP, and
 * errors other than a missing component propagate.
 */
async function resolveReal(p: string, links = { followed: 0 }): Promise<string> {
  const absolute = path.resolve(p);
  const above = path.dirname(absolute);
  if (above === absolute) return absolute;
  const parent = await resolveReal(above, links);
  const candidate = path.join(parent, path.basename(absolute));
  if (!(await lstatIfExists(candidate))?.isSymbolicLink()) return candidate;
  links.followed += 1;
  if (links.followed > MAX_SYMLINKS) {
    throw Object.assign(new Error(`ELOOP: too many symbolic links encountered, resolving '${p}'`), {
      code: 'ELOOP',
    });
  }
  return resolveReal(path.resolve(parent, await readlink(candidate)), links);
}

/** `lstat` of `p`, or undefined when it does not exist; other errors propagate. */
async function lstatIfExists(p: string): Promise<BigIntStats | undefined> {
  try {
    return await lstat(p, { bigint: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** `p` and each directory above it, up to the filesystem root. */
function ancestors(p: string): string[] {
  const parent = path.dirname(p);
  return parent === p ? [p] : [p, ...ancestors(parent)];
}

/** Device and inode: the identity every name of one file shares. */
function identity(stats: BigIntStats): string {
  return `${stats.dev}:${stats.ino}`;
}

/** The identity of `p`, which names no symlink; undefined when it does not exist. */
async function identityOf(p: string): Promise<string | undefined> {
  const stats = await lstatIfExists(p);
  return stats === undefined ? undefined : identity(stats);
}

/**
 * The identities of `root` and, when it is a directory, of everything under
 * it, so a hard link to any file there, or a second mount of any directory
 * there, is recognized. Symlinks under `root` are not followed: each
 * contributes its own identity, not its target's. A file or directory seen
 * once (through a hard link or a second mount inside `root`) is not
 * visited again, so the walk ends.
 */
async function identitiesWithin(root: string): Promise<Set<string>> {
  const found = new Set<string>();
  const visit = async (p: string): Promise<void> => {
    const stats = await lstatIfExists(p);
    if (stats === undefined) return;
    const id = identity(stats);
    if (found.has(id)) return;
    found.add(id);
    if (!stats.isDirectory()) return;
    for (const name of await readdir(p)) await visit(path.join(p, name));
  };
  await visit(root);
  return found;
}

/**
 * Whether `target` is `root` or lies inside it: by resolved path, or by an
 * ancestor of `target` (itself included) whose identity is in `rootIds`.
 */
function reaches(
  target: string,
  targetIds: (string | undefined)[],
  root: string,
  rootIds: ReadonlySet<string>,
): boolean {
  const relative = path.relative(root, target);
  const inside =
    relative === '' ||
    (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
  return inside || targetIds.some((id) => id !== undefined && rootIds.has(id));
}
