import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderStatus } from './status.js';

const ENV = [
  'GOOGLE_MCP_DIR',
  'GOOGLE_MCP_TOKEN',
  'GOOGLE_MCP_CLIENT_SECRET',
  'GOOGLE_MCP_ACCOUNT',
] as const;
const saved: Record<string, string | undefined> = {};
let dir: string;
const DAY = 24 * 3600 * 1000;

beforeEach(() => {
  for (const k of ENV) saved[k] = process.env[k];
  dir = mkdtempSync(path.join(os.tmpdir(), 'doctor-status-'));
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

function token(
  label: string,
  opts: { scope?: string; refreshExpiresIn?: number; ageMs?: number; raw?: string } = {},
): void {
  const tokens = path.join(dir, 'tokens');
  mkdirSync(tokens, { recursive: true });
  const file = path.join(tokens, `${label}.json`);
  if (opts.raw !== undefined) {
    writeFileSync(file, opts.raw);
  } else {
    const body: Record<string, unknown> = { access_token: 'a', refresh_token: 'r' };
    if (opts.scope !== undefined) body['scope'] = opts.scope;
    if (opts.refreshExpiresIn !== undefined)
      body['refresh_token_expires_in'] = opts.refreshExpiresIn;
    writeFileSync(file, JSON.stringify(body));
  }
  if (opts.ageMs !== undefined) {
    const t = (Date.now() - opts.ageMs) / 1000;
    utimesSync(file, t, t);
  }
}

describe('renderStatus', () => {
  it('reports when there are no accounts', () => {
    const log = spyOn(console, 'log').mockImplementation(() => {});
    renderStatus();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('No accounts found'));
    log.mockRestore();
  });

  it('prints a table and flags due accounts', () => {
    writeFileSync(
      path.join(dir, 'accounts.json'),
      JSON.stringify([{ label: 'fresh' }, { label: 'gone' }]),
    );
    token('fresh', { ageMs: DAY });
    const table = spyOn(console, 'table').mockImplementation(() => {});
    const log = spyOn(console, 'log').mockImplementation(() => {});
    renderStatus();
    expect(table).toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('need re-auth'));
    table.mockRestore();
    log.mockRestore();
  });

  it('prints a table with no due note when all fresh', () => {
    writeFileSync(path.join(dir, 'accounts.json'), JSON.stringify([{ label: 'fresh' }]));
    token('fresh', { ageMs: DAY });
    const table = spyOn(console, 'table').mockImplementation(() => {});
    const log = spyOn(console, 'log').mockImplementation(() => {});
    renderStatus();
    expect(table).toHaveBeenCalled();
    expect(log).not.toHaveBeenCalledWith(expect.stringContaining('need re-auth'));
    table.mockRestore();
    log.mockRestore();
  });
});
