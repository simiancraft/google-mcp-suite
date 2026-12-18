import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OAuth2Client } from 'google-auth-library';
import { startConsent } from './consent.js';

const ENV = ['GOOGLE_MCP_DIR', 'GOOGLE_MCP_CLIENT_SECRET', 'GOOGLE_MCP_TOKEN'] as const;
const saved: Record<string, string | undefined> = {};
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'consent-'));
  writeFileSync(
    path.join(dir, 'client_secret.json'),
    JSON.stringify({ installed: { client_id: 'id', client_secret: 'secret' } }),
  );
  for (const key of ENV) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  process.env['GOOGLE_MCP_DIR'] = dir;
});

afterEach(() => {
  for (const key of ENV) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  rmSync(dir, { recursive: true, force: true });
});

const redirect = async () => 'http://127.0.0.1:8766/oauth2callback';
const lockFile = () => path.join(dir, 'tokens', '.auth.lock');
const tokenFile = (account: string) => path.join(dir, 'tokens', `${account}.json`);

describe('startConsent', () => {
  it('builds the doctor-identical authorization URL for the given redirect', async () => {
    const consent = await startConsent({ account: 'me@example.com', redirect });
    const url = new URL(consent.authUrl);
    expect(url.searchParams.get('redirect_uri')).toBe(consent.redirectUri);
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe(consent.state);
    expect(url.searchParams.get('login_hint')).toBe('me@example.com');
    expect(consent.state).toMatch(/^[0-9a-f]{32}$/);
    consent.cancel();
  });

  it('holds the lock until cancelled, then rejects done and refuses completion', async () => {
    const consent = await startConsent({ account: 'alias', redirect });
    expect(new URL(consent.authUrl).searchParams.get('login_hint')).toBeNull();
    expect(existsSync(lockFile())).toBe(true);
    await expect(startConsent({ account: 'other', redirect })).rejects.toThrow(
      /Another authorization is in progress/,
    );
    expect(consent.accepting()).toBe(true);
    consent.cancel();
    await expect(consent.done).rejects.toThrow('Authorization cancelled.');
    expect(existsSync(lockFile())).toBe(false);
    expect(consent.accepting()).toBe(false);
    expect(await consent.complete('code')).toBe('busy');
    consent.cancel(new Error('ignored once ended'));
  });

  it('saves the token once; a second completion is busy', async () => {
    const spy = spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
      tokens: { access_token: 'a', refresh_token: 'r' },
    } as never);
    try {
      const consent = await startConsent({ account: 'alias', redirect, loginHint: 'x@y.z' });
      expect(new URL(consent.authUrl).searchParams.get('login_hint')).toBe('x@y.z');
      expect(await consent.complete('code')).toBe('saved');
      await consent.done;
      expect(JSON.parse(readFileSync(tokenFile('alias'), 'utf8')).refresh_token).toBe('r');
      expect(JSON.parse(readFileSync(path.join(dir, 'accounts.json'), 'utf8'))).toEqual([
        { label: 'alias', email: 'x@y.z' },
      ]);
      expect(await consent.complete('code')).toBe('busy');
      expect(existsSync(lockFile())).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it('writes through GOOGLE_MCP_TOKEN without a roster entry', async () => {
    const spy = spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
      tokens: { access_token: 'a', refresh_token: 'r' },
    } as never);
    process.env['GOOGLE_MCP_TOKEN'] = path.join(dir, 'single.json');
    try {
      const consent = await startConsent({ account: 'alias', redirect, loginHint: 'x@y.z' });
      expect(await consent.complete('code')).toBe('saved');
      expect(JSON.parse(readFileSync(path.join(dir, 'single.json'), 'utf8')).refresh_token).toBe(
        'r',
      );
      expect(existsSync(path.join(dir, 'accounts.json'))).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it('refuses a response without a refresh token and keeps the previous token', async () => {
    const spy = spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
      tokens: { access_token: 'a' },
    } as never);
    try {
      const consent = await startConsent({ account: 'alias', redirect });
      writeFileSync(path.join(dir, 'tokens', 'alias.json'), '{"refresh_token":"old"}');
      await expect(consent.complete('code')).rejects.toThrow(
        'Google returned no refresh token for alias; nothing was saved. Authorize it again.',
      );
      await expect(consent.done).rejects.toThrow(/no refresh token/);
      expect(JSON.parse(readFileSync(tokenFile('alias'), 'utf8')).refresh_token).toBe('old');
      expect(existsSync(lockFile())).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it('releases the lock when the redirect cannot be produced', async () => {
    await expect(
      startConsent({
        account: 'alias',
        redirect: async () => {
          throw new Error('port busy');
        },
      }),
    ).rejects.toThrow('port busy');
    expect(existsSync(lockFile())).toBe(false);
  });
});
