import { describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeTempRoot, openTempRoot } from './temp-root.js';

const KEYS = ['TMPDIR', 'TEMP', 'TMP'] as const;

function snapshot(): Record<string, string | undefined> {
  return Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
}

function apply(values: Record<string, string | undefined>): void {
  for (const key of KEYS) {
    const value = values[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function scratch(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'temp-root-'));
}

describe('openTempRoot', () => {
  it('makes a directory under the temp directory and points os.tmpdir() at it', () => {
    const outer = snapshot();
    const before = os.tmpdir();
    const root = openTempRoot();
    try {
      expect(path.dirname(root)).toBe(before);
      expect(path.basename(root)).toStartWith('google-mcp-suite-test-');
      expect(os.tmpdir()).toBe(root);
      expect(snapshot()).toStrictEqual({ TMPDIR: root, TEMP: root, TMP: root });
    } finally {
      apply(outer);
      closeTempRoot(root);
    }
    expect(os.tmpdir()).toBe(before);
  });
});

describe('closeTempRoot', () => {
  it('removes an empty root without complaint', () => {
    const root = scratch();
    closeTempRoot(root);
    expect(existsSync(root)).toBe(false);
  });

  it('names what a test left behind, and still removes the root', () => {
    const root = scratch();
    mkdirSync(path.join(root, 'attach-1'));
    writeFileSync(path.join(root, 'attach-1', 'packet.pdf'), 'bytes');
    writeFileSync(path.join(root, 'stray.txt'), 'bytes');

    expect(() => closeTempRoot(root)).toThrow(
      'The test run left 2 entries under os.tmpdir(): attach-1, stray.txt. Remove each one',
    );
    expect(existsSync(root)).toBe(false);
  });

  it('names the first ten and counts the rest', () => {
    const root = scratch();
    for (let n = 0; n < 12; n += 1)
      mkdirSync(path.join(root, `left-${String(n).padStart(2, '0')}`));

    expect(() => closeTempRoot(root)).toThrow(
      'left 12 entries under os.tmpdir(): left-00, left-01, left-02, left-03, left-04, ' +
        'left-05, left-06, left-07, left-08, left-09, and 2 more. Remove',
    );
    expect(existsSync(root)).toBe(false);
  });
});
