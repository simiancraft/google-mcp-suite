import { describe, expect, it } from 'bun:test';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { readJsonFile, writeJsonFile } from './json.js';

const Shape = z.object({ name: z.string() });

describe('readJsonFile', () => {
  it('parses and validates in one step', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'json-util-'));
    try {
      const file = path.join(dir, 'ok.json');
      writeFileSync(file, '{"name":"x","extra":1}');
      expect(readJsonFile(file, Shape)).toEqual({ name: 'x' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('throws on a missing file and on a shape mismatch', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'json-util-'));
    try {
      expect(() => readJsonFile(path.join(dir, 'absent.json'), Shape)).toThrow(/ENOENT/);
      const file = path.join(dir, 'bad.json');
      writeFileSync(file, '{"name":42}');
      expect(() => readJsonFile(file, Shape)).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('names only the file when it is not JSON, never quoting its text', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'json-util-'));
    try {
      const file = path.join(dir, 'token.json');
      // Node's message for this quotes the text around the fault.
      writeFileSync(file, 'x{"refresh_token":"1//0g-secret"}');
      expect(() => readJsonFile(file, Shape)).toThrow(
        new SyntaxError(`${file} is not valid JSON.`),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('writeJsonFile', () => {
  it('replaces the file with mode 0600 and leaves no temporary file behind', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'json-util-'));
    try {
      const file = path.join(dir, 'token.json');
      writeFileSync(file, '{"old":true}', { mode: 0o644 });
      writeJsonFile(file, { refresh_token: 'new' });
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ refresh_token: 'new' });
      expect(statSync(file).mode & 0o777).toBe(0o600);
      expect(readdirSync(dir)).toEqual(['token.json']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('with exclusive, creates the file only when nothing is there', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'json-util-'));
    try {
      const file = path.join(dir, 'client_secret.json');
      writeJsonFile(file, { first: true }, { exclusive: true });
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ first: true });
      expect(statSync(file).mode & 0o777).toBe(0o600);
      expect(() => writeJsonFile(file, { second: true }, { exclusive: true })).toThrow(/EEXIST/);
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ first: true });
      expect(readdirSync(dir)).toEqual(['client_secret.json']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the previous file and removes the temporary one when the rename fails', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'json-util-'));
    try {
      // A non-empty directory where the file belongs: the rename over it fails.
      const blocked = path.join(dir, 'blocked.json');
      mkdirSync(blocked);
      writeFileSync(path.join(blocked, 'keep'), 'x');
      expect(() => writeJsonFile(blocked, { a: 1 })).toThrow();
      expect(readdirSync(dir)).toEqual(['blocked.json']);
      expect(readdirSync(blocked)).toEqual(['keep']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails without writing when the directory does not exist', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'json-util-'));
    try {
      expect(() => writeJsonFile(path.join(dir, 'missing', 'x.json'), {})).toThrow(/ENOENT/);
      expect(readdirSync(dir)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
