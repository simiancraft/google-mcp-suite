import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { acquireAuthLock } from './lock.js';

const MINUTE = 60 * 1000;
let dir: string;
let file: string;

beforeEach(() => {
  dir = path.join(mkdtempSync(path.join(os.tmpdir(), 'auth-lock-')), 'tokens');
  file = path.join(dir, '.auth.lock');
});

afterEach(() => {
  rmSync(path.dirname(dir), { recursive: true, force: true });
});

function holdAs(holder: {
  pid: number;
  host?: string;
  startedAt: number;
  timeoutMs: number;
}): void {
  acquireAuthLock(dir, MINUTE)();
  writeFileSync(file, JSON.stringify(holder));
}

/** A pid that just exited, so no process answers to it. */
function deadPid(): number {
  const child = spawnSync(process.execPath, ['--version']);
  if (child.pid === undefined) throw new Error('could not spawn a probe process');
  return child.pid;
}

describe('acquireAuthLock', () => {
  it('creates the directory 0700, records the holder, and releases the lock', () => {
    const release = acquireAuthLock(dir, 5 * MINUTE);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    const holder = JSON.parse(readFileSync(file, 'utf8'));
    expect(holder).toEqual({
      pid: process.pid,
      host: os.hostname(),
      startedAt: expect.any(Number),
      timeoutMs: 5 * MINUTE,
    });
    release();
    expect(existsSync(file)).toBe(false);
  });

  it('refuses while a running flow holds the lock', () => {
    const startedAt = Date.now();
    holdAs({ pid: process.pid, startedAt, timeoutMs: 5 * MINUTE });
    expect(() => acquireAuthLock(dir, MINUTE)).toThrow(
      `Another authorization is in progress (pid ${process.pid}, since ${new Date(startedAt).toISOString()}); run one auth command at a time, and rerun once it finishes.`,
    );
    expect(JSON.parse(readFileSync(file, 'utf8')).startedAt).toBe(startedAt);
  });

  it('replaces a lock whose holder is no longer running', () => {
    holdAs({ pid: deadPid(), startedAt: Date.now(), timeoutMs: 5 * MINUTE });
    const release = acquireAuthLock(dir, MINUTE);
    expect(JSON.parse(readFileSync(file, 'utf8')).pid).toBe(process.pid);
    release();
  });

  it('keeps a lock from another host while it is young, even when its pid is not running here', () => {
    const startedAt = Date.now();
    const pid = deadPid();
    holdAs({ pid, host: 'other-container', startedAt, timeoutMs: 5 * MINUTE });
    expect(() => acquireAuthLock(dir, MINUTE)).toThrow(
      `Another authorization is in progress (pid ${pid} on other-container, since ${new Date(startedAt).toISOString()})`,
    );
  });

  it('replaces a lock from another host once it outlives its timeout', () => {
    holdAs({
      pid: process.pid,
      host: 'other-container',
      startedAt: Date.now() - 10 * MINUTE,
      timeoutMs: MINUTE,
    });
    const release = acquireAuthLock(dir, MINUTE);
    expect(JSON.parse(readFileSync(file, 'utf8')).host).toBe(os.hostname());
    release();
  });

  it('judges a lock without a host name by its pid, as this host', () => {
    holdAs({ pid: deadPid(), startedAt: Date.now(), timeoutMs: 5 * MINUTE });
    acquireAuthLock(dir, MINUTE)();
    holdAs({ pid: deadPid(), host: os.hostname(), startedAt: Date.now(), timeoutMs: 5 * MINUTE });
    acquireAuthLock(dir, MINUTE)();
  });

  it('replaces a lock older than its holder timeout, even when the pid is running', () => {
    holdAs({ pid: process.pid, startedAt: Date.now() - 10 * MINUTE, timeoutMs: MINUTE });
    const release = acquireAuthLock(dir, MINUTE);
    expect(JSON.parse(readFileSync(file, 'utf8')).timeoutMs).toBe(MINUTE);
    release();
    expect(existsSync(file)).toBe(false);
  });

  it('judges a torn lock by its age: refused while fresh, replaced once old', () => {
    acquireAuthLock(dir, MINUTE)();
    writeFileSync(file, '');
    expect(() => acquireAuthLock(dir, MINUTE)).toThrow(
      'Another authorization is in progress; run one auth command at a time, and rerun once it finishes.',
    );
    const old = (Date.now() - 10 * MINUTE) / 1000;
    utimesSync(file, old, old);
    const release = acquireAuthLock(dir, MINUTE);
    expect(JSON.parse(readFileSync(file, 'utf8')).pid).toBe(process.pid);
    release();
  });

  it('release leaves a lock another flow took over', () => {
    const release = acquireAuthLock(dir, MINUTE);
    const successor = JSON.stringify({ pid: process.pid, startedAt: Date.now(), timeoutMs: 1 });
    writeFileSync(file, successor);
    release();
    expect(readFileSync(file, 'utf8')).toBe(successor);
  });

  it('release tolerates a lock that is already gone', () => {
    const release = acquireAuthLock(dir, MINUTE);
    rmSync(file);
    expect(release).not.toThrow();
    expect(existsSync(file)).toBe(false);
  });

  it('fails loudly when the tokens path is not a directory', () => {
    writeFileSync(path.join(path.dirname(dir), 'tokens'), 'not a directory');
    expect(() => acquireAuthLock(dir, MINUTE)).toThrow();
  });
});
