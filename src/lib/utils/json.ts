import { randomBytes } from 'node:crypto';
import {
  closeSync,
  fsyncSync,
  linkSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeSync,
} from 'node:fs';
import type { z } from 'zod';

/**
 * Read a JSON file and validate it in one step: the suite's one boundary for
 * trusting on-disk JSON (the client secret, token files, the roster). Filesystem errors (ENOENT
 * included) and zod issues both throw; callers own the fallback policy.
 * Malformed JSON throws a `SyntaxError` that names only the file: the
 * runtime's own message can quote the text around the fault, and these files
 * hold credentials.
 */
export function readJsonFile<S extends z.ZodType>(path: string, schema: S): z.infer<S> {
  const text = readFileSync(path, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new SyntaxError(`${path} is not valid JSON.`);
  }
  return schema.parse(parsed);
}

/**
 * Replace `path` with `value` as JSON, atomically, for the suite's credential
 * and roster files. The bytes go to a sibling temporary file, created
 * exclusively with mode 0600 and named so it never ends in `.json` (a scan of
 * `tokens/` cannot mistake it for an account), are flushed to disk, and the
 * file is renamed over `path`. A failure at any step removes the temporary
 * file and leaves the previous `path` as it was. With `exclusive`, the
 * write fails (EEXIST) instead of replacing an existing `path`. Modes do not
 * hold on filesystems without POSIX permissions, such as CIFS and SMB mounts.
 */
export function writeJsonFile(
  path: string,
  value: unknown,
  options: { exclusive?: boolean } = {},
): void {
  const temporary = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  let fd: number | undefined;
  try {
    fd = openSync(temporary, 'wx', 0o600);
    writeSync(fd, JSON.stringify(value));
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    // A hard link creates `path` only if nothing is there (EEXIST otherwise);
    // a rename would replace it.
    if (options.exclusive) linkSync(temporary, path);
    else renameSync(temporary, path);
  } catch (error) {
    if (fd !== undefined) closeSync(fd);
    throw error;
  } finally {
    rmSync(temporary, { force: true });
  }
}
