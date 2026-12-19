import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { accountsFile, loadAccounts, removeAccount, saveAccount, toAccount } from './accounts.js';
import { acquireAuthLock } from './lock.js';

const ENV = [
  'GOOGLE_MCP_DIR',
  'GOOGLE_MCP_TOKEN',
  'GOOGLE_MCP_CLIENT_SECRET',
  'GOOGLE_MCP_ACCOUNT',
] as const;
const saved: Record<string, string | undefined> = {};
let dir: string;

beforeEach(() => {
  for (const k of ENV) saved[k] = process.env[k];
  dir = mkdtempSync(path.join(os.tmpdir(), 'auth-accounts-'));
  for (const k of ENV) delete process.env[k];
  process.env['GOOGLE_MCP_DIR'] = dir;
});

afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(dir, { recursive: true, force: true });
});

describe('toAccount', () => {
  it('treats a bare email as its own label and login hint', () => {
    expect(toAccount('me@gmail.com', [])).toEqual({ label: 'me@gmail.com', email: 'me@gmail.com' });
  });

  it('treats a non-email as a label only', () => {
    expect(toAccount('personal', [])).toEqual({ label: 'personal' });
  });

  it('resolves a known roster label', () => {
    const roster = [{ label: 'work', email: 'me@corp.com' }];
    expect(toAccount('work', roster)).toEqual({ label: 'work', email: 'me@corp.com' });
  });

  it('resolves a known roster email', () => {
    const roster = [{ label: 'work', email: 'me@corp.com' }];
    expect(toAccount('me@corp.com', roster)).toEqual({ label: 'work', email: 'me@corp.com' });
  });
});

describe('accountsFile', () => {
  it('is accounts.json under the config dir', () => {
    expect(accountsFile()).toBe(path.join(dir, 'accounts.json'));
  });
});

describe('loadAccounts', () => {
  it('reads a valid roster file', () => {
    writeFileSync(
      path.join(dir, 'accounts.json'),
      JSON.stringify([{ label: 'a', email: 'a@x.com' }]),
    );
    expect(loadAccounts()).toEqual([{ label: 'a', email: 'a@x.com' }]);
  });

  it('throws on a malformed roster (and rethrows past the catch)', () => {
    writeFileSync(path.join(dir, 'accounts.json'), JSON.stringify({ not: 'an array' }));
    expect(() => loadAccounts()).toThrow(/array of/);
  });

  it('rethrows non-shape errors (broken JSON) untranslated', () => {
    writeFileSync(path.join(dir, 'accounts.json'), '{not json');
    expect(() => loadAccounts()).toThrow(SyntaxError);
  });

  it('infers labels from token files when no roster exists', () => {
    const tokens = path.join(dir, 'tokens');
    mkdirSync(tokens, { recursive: true });
    writeFileSync(path.join(tokens, 'simiancraft.json'), '{}');
    writeFileSync(path.join(tokens, 'personal.json'), '{}');
    writeFileSync(path.join(tokens, 'notes.txt'), 'ignore me');
    expect(
      loadAccounts()
        .map((a) => a.label)
        .sort(),
    ).toEqual(['personal', 'simiancraft']);
  });

  it('returns [] when neither roster nor tokens dir exist', () => {
    expect(loadAccounts()).toEqual([]);
  });
});

describe('saveAccount', () => {
  const roster = () => JSON.parse(readFileSync(accountsFile(), 'utf8'));
  const tokens = (...labels: string[]) => {
    mkdirSync(path.join(dir, 'tokens'), { recursive: true });
    for (const label of labels) writeFileSync(path.join(dir, 'tokens', `${label}.json`), '{}');
  };

  it('writes no file for a bare email label or an alias without an email', () => {
    saveAccount({ label: 'me@gmail.com', email: 'me@gmail.com' });
    saveAccount({ label: 'personal' });
    expect(existsSync(accountsFile())).toBe(false);
  });

  it('creates the file for an alias with an email, seeded from the token files, mode 0600', () => {
    tokens('old@gmail.com', 'work');
    saveAccount({ label: 'personal', email: 'me@gmail.com' });
    const written: { label: string; email?: string }[] = roster();
    expect(written.at(-1)).toEqual({ label: 'personal', email: 'me@gmail.com' });
    expect(written.map((entry) => entry.label).sort((a, b) => a.localeCompare(b))).toEqual([
      'old@gmail.com',
      'personal',
      'work',
    ]);
    expect(statSync(accountsFile()).mode & 0o777).toBe(0o600);
  });

  it('upserts into an existing file, keeping other entries and a listed email', () => {
    writeFileSync(
      accountsFile(),
      JSON.stringify([{ label: 'work', email: 'w@x.com' }, { label: 'personal' }]),
    );
    saveAccount({ label: 'new@gmail.com', email: 'new@gmail.com' });
    saveAccount({ label: 'personal', email: 'me@gmail.com' });
    saveAccount({ label: 'work' });
    expect(roster()).toEqual([
      { label: 'work', email: 'w@x.com' },
      { label: 'personal', email: 'me@gmail.com' },
      { label: 'new@gmail.com', email: 'new@gmail.com' },
    ]);
  });

  it('leaves an unchanged entry untouched', () => {
    writeFileSync(accountsFile(), '[{"label":"work","email":"w@x.com"}]');
    saveAccount({ label: 'work', email: 'w@x.com' });
    expect(readFileSync(accountsFile(), 'utf8')).toBe('[{"label":"work","email":"w@x.com"}]');
  });

  it('refuses to rewrite a malformed roster', () => {
    writeFileSync(accountsFile(), '{"not":"a list"}');
    expect(() => saveAccount({ label: 'work', email: 'w@x.com' })).toThrow(
      'accounts.json must be an array of { label, email? }.',
    );
  });
});

describe('removeAccount', () => {
  const token = (label: string) => path.join(dir, 'tokens', `${label}.json`);
  const seed = (labels: string[]) => {
    mkdirSync(path.join(dir, 'tokens'), { recursive: true });
    for (const label of labels) writeFileSync(token(label), '{"refresh_token":"r"}');
  };

  it('deletes the token and drops the roster entry, keeping the others', () => {
    seed(['work', 'home']);
    writeFileSync(
      accountsFile(),
      JSON.stringify([{ label: 'work', email: 'w@example.com' }, { label: 'home' }]),
    );
    expect(removeAccount('work')).toEqual({ token: true, listed: true });
    expect(existsSync(token('work'))).toBe(false);
    expect(existsSync(token('home'))).toBe(true);
    expect(loadAccounts()).toEqual([{ label: 'home' }]);
    expect(existsSync(path.join(dir, 'tokens', '.auth.lock'))).toBe(false);
  });

  it('reports what it did not find, and creates no roster', () => {
    seed(['home']);
    expect(removeAccount('ghost')).toEqual({ token: false, listed: false });
    expect(removeAccount('home')).toEqual({ token: true, listed: false });
    expect(existsSync(accountsFile())).toBe(false);
  });

  it('leaves the roster file alone when the label is not listed', () => {
    seed(['work']);
    writeFileSync(accountsFile(), JSON.stringify([{ label: 'home' }]));
    const before = statSync(accountsFile()).mtimeMs;
    expect(removeAccount('work')).toEqual({ token: true, listed: false });
    expect(statSync(accountsFile()).mtimeMs).toBe(before);
  });

  it('refuses while a consent holds the lock, an invalid label, and GOOGLE_MCP_TOKEN', () => {
    seed(['work']);
    const release = acquireAuthLock(path.join(dir, 'tokens'), 60_000);
    try {
      expect(() => removeAccount('work')).toThrow(/Another authorization is in progress/);
      expect(existsSync(token('work'))).toBe(true);
    } finally {
      release();
    }
    expect(() => removeAccount('../work')).toThrow(/Invalid account name/);
    process.env['GOOGLE_MCP_TOKEN'] = token('work');
    expect(() => removeAccount('work')).toThrow(/GOOGLE_MCP_TOKEN names one token file/);
    expect(existsSync(token('work'))).toBe(true);
  });
});
