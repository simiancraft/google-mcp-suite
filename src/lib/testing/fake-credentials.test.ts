import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fakeCredentials } from './fake-credentials.js';

const KEYS = [
  'GOOGLE_MCP_DIR',
  'GOOGLE_MCP_TOKEN',
  'GOOGLE_MCP_CLIENT_SECRET',
  'GOOGLE_MCP_ACCOUNT',
] as const;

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

describe('fakeCredentials', () => {
  it('writes a client secret and a token, then restores set and unset variables', () => {
    const outer = snapshot();
    apply({ GOOGLE_MCP_ACCOUNT: 'preset', GOOGLE_MCP_TOKEN: '/preset/token.json' });
    try {
      const restore = fakeCredentials('me');
      const dir = process.env['GOOGLE_MCP_DIR'] ?? '';
      expect(process.env['GOOGLE_MCP_ACCOUNT']).toBeUndefined();
      expect(process.env['GOOGLE_MCP_TOKEN']).toBeUndefined();
      expect(readFileSync(path.join(dir, 'tokens', 'me.json'), 'utf8')).toContain('fake-refresh');
      expect(existsSync(path.join(dir, 'client_secret.json'))).toBe(true);

      restore();
      expect(process.env['GOOGLE_MCP_ACCOUNT']).toBe('preset');
      expect(process.env['GOOGLE_MCP_TOKEN']).toBe('/preset/token.json');
      expect(process.env['GOOGLE_MCP_DIR']).toBeUndefined();
      expect(existsSync(dir)).toBe(false);
    } finally {
      apply(outer);
    }
  });
});
