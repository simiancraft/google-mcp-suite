import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const src = join(import.meta.dir, '..');

/** Every test file under src, as a path relative to src. */
const testFiles = (): string[] =>
  readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((path) =>
    path.endsWith('.test.ts'),
  );

/**
 * A test that makes a directory under the system temp directory must remove it: the suite runs
 * on every gate, and a machine whose /tmp is a capped tmpfs filled with leftovers until nothing
 * else could write there. This is a floor, not a proof: a file that removes one directory and
 * leaks another passes it.
 */
describe('temporary directories in tests', () => {
  it('are removed by every test file that makes them', () => {
    const leaking = testFiles().filter((path) => {
      const source = readFileSync(join(src, path), 'utf8');
      return /\b(?:tmpdir|mkdtemp|mkdtempSync)\(/.test(source) && !/\b(?:rm|rmSync)\(/.test(source);
    });
    expect(leaking).toEqual([]);
  });
});
