import { chmodSync } from 'node:fs';
import path from 'node:path';

/**
 * Mark each published bin executable after `tsc` emits it (`tsc` writes files
 * without the execute bit). `bins` is package.json's `bin` map, so the set is
 * the published bins by construction; each target resolves against `root`, the
 * package root. A target that was not emitted throws, failing the build.
 * Returns the absolute paths marked.
 */
export function markBinsExecutable(bins: Record<string, string>, root: string): string[] {
  const targets = Object.values(bins).map((target) => path.resolve(root, target));
  for (const target of targets) chmodSync(target, 0o755);
  return targets;
}
