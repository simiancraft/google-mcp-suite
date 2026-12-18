import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pkg from '../../package.json' with { type: 'json' };
import { markBinsExecutable } from './bins.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'bins-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('markBinsExecutable', () => {
  it('marks every bin in the package bin map 0755, resolved against the root', () => {
    for (const target of Object.values(pkg.bin)) {
      const file = path.resolve(root, target);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, '', { mode: 0o644 });
    }
    const marked = markBinsExecutable(pkg.bin, root);
    expect(marked).toEqual(Object.values(pkg.bin).map((target) => path.resolve(root, target)));
    for (const file of marked) expect(statSync(file).mode & 0o777).toBe(0o755);
  });

  it('fails when a bin target was never emitted', () => {
    expect(() => markBinsExecutable({ missing: './dist/missing/index.js' }, root)).toThrow(
      /ENOENT/,
    );
  });
});
