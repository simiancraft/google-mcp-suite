import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** What `os.tmpdir()` reads: `TMPDIR` first on POSIX, `TEMP` then `TMP` on Windows. */
const ENV = ['TMPDIR', 'TEMP', 'TMP'] as const;

/** How many leftover names the error spells out before it only counts. */
const NAMED = 10;

/**
 * Makes a private directory under the system temp directory and points
 * `os.tmpdir()` at it, so everything a test run creates lands in one place
 * that no concurrent run shares. Returns the directory for `closeTempRoot`.
 */
export function openTempRoot(): string {
  const root = mkdtempSync(path.join(os.tmpdir(), 'google-mcp-suite-test-'));
  for (const key of ENV) process.env[key] = root;
  return root;
}

/**
 * Removes the root with whatever is still in it, then throws when a test left
 * something behind: a test that creates a directory under `os.tmpdir()`
 * removes it itself, since a leak repeated on every run fills the machine's
 * temp volume.
 */
export function closeTempRoot(root: string): void {
  const leftovers = readdirSync(root).sort();
  rmSync(root, { recursive: true, force: true });
  if (leftovers.length === 0) return;
  const named = leftovers.slice(0, NAMED).join(', ');
  const more = leftovers.length > NAMED ? `, and ${leftovers.length - NAMED} more` : '';
  throw new Error(
    `The test run left ${leftovers.length} entries under os.tmpdir(): ${named}${more}. ` +
      'Remove each one in the test that creates it (afterEach, afterAll, or try/finally).',
  );
}
