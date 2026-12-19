import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import {
  chmodSync,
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
import { clientSummary, installClientSecret, loadClientSecret, revokeToken } from './client.js';

const ENV = ['GOOGLE_MCP_DIR', 'GOOGLE_MCP_CLIENT_SECRET', 'GOOGLE_MCP_TOKEN'] as const;
const saved: Record<string, string | undefined> = {};
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'auth-client-'));
  for (const key of ENV) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  process.env['GOOGLE_MCP_DIR'] = dir;
});

afterEach(() => {
  mock.restore();
  for (const key of ENV) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  rmSync(dir, { recursive: true, force: true });
});

const write = (value: unknown) =>
  writeFileSync(path.join(dir, 'client_secret.json'), JSON.stringify(value));

describe('clientSummary', () => {
  it('is undefined when no client secret file exists', () => {
    expect(clientSummary()).toBeUndefined();
  });

  it('names the kind, id, and project, never the secret', () => {
    write({ web: { client_id: 'id-1', client_secret: 'shh', project_id: 'proj' } });
    const summary = clientSummary();
    expect(summary).toEqual({ kind: 'web', clientId: 'id-1', projectId: 'proj' });
    expect(JSON.stringify(summary)).not.toContain('shh');
    write({ installed: { client_id: 'id-2', client_secret: 'shh' } });
    expect(clientSummary()).toEqual({ kind: 'installed', clientId: 'id-2' });
  });

  it('throws for an invalid file, as loadClientSecret does', () => {
    write({ installed: { client_id: 'id-only' } });
    expect(() => clientSummary()).toThrow(/Invalid OAuth client secret/);
    expect(() => loadClientSecret()).toThrow(/Invalid OAuth client secret/);
  });
});

describe('installClientSecret', () => {
  const upload = (kind: 'installed' | 'web', id: string, extra: object = {}) =>
    JSON.stringify({
      [kind]: {
        client_id: id,
        client_secret: `secret-${id}`,
        auth_uri: 'https://accounts.google.com/o/oauth2/auth',
        redirect_uris: ['http://localhost'],
        ...extra,
      },
    });
  const onDisk = () => JSON.parse(readFileSync(path.join(dir, 'client_secret.json'), 'utf8'));

  it('installs into an empty install, keeping only the fields the suite reads', () => {
    rmSync(dir, { recursive: true, force: true });
    const result = installClientSecret(upload('installed', 'id-1', { project_id: 'proj' }));
    expect(result).toEqual({
      action: 'installed',
      client: { kind: 'installed', clientId: 'id-1', projectId: 'proj' },
    });
    expect(onDisk()).toEqual({
      installed: { client_id: 'id-1', client_secret: 'secret-id-1', project_id: 'proj' },
    });
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(path.join(dir, 'client_secret.json')).mode & 0o777).toBe(0o600);
  });

  it('rotates the secret of the same client', () => {
    installClientSecret(upload('web', 'id-1'));
    const result = installClientSecret(
      JSON.stringify({ web: { client_id: 'id-1', client_secret: 'rotated' } }),
    );
    expect(result).toEqual({ action: 'rotated', client: { kind: 'web', clientId: 'id-1' } });
    expect(onDisk()).toEqual({ web: { client_id: 'id-1', client_secret: 'rotated' } });
  });

  it('refuses a different client, leaving the installed one', () => {
    installClientSecret(upload('installed', 'id-1'));
    expect(() => installClientSecret(upload('installed', 'id-2'))).toThrow(
      /A different OAuth client is installed \(id-1\)/,
    );
    expect(onDisk().installed.client_id).toBe('id-1');
  });

  it('refuses when the installed file cannot be read', () => {
    write({ installed: { client_id: 'only-id' } });
    expect(() => installClientSecret(upload('installed', 'only-id'))).toThrow(
      /The installed client file cannot be read \(Invalid OAuth client secret/,
    );
  });

  it('refuses anything but exactly one non-empty client', () => {
    for (const raw of [
      'not json',
      '{}',
      '[]',
      JSON.stringify({ installed: { client_id: 'a' } }),
      JSON.stringify({ installed: { client_id: ' ', client_secret: 'b' } }),
      JSON.stringify({
        installed: { client_id: 'a', client_secret: 'b' },
        web: { client_id: 'a', client_secret: 'b' },
      }),
    ]) {
      expect(() => installClientSecret(raw)).toThrow(/That is not an OAuth client JSON/);
    }
  });

  it('never creates the directory GOOGLE_MCP_CLIENT_SECRET names', () => {
    process.env['GOOGLE_MCP_CLIENT_SECRET'] = path.join(dir, 'absent', 'client.json');
    expect(() => installClientSecret(upload('installed', 'id-1'))).toThrow(/ENOENT/);
    expect(existsSync(path.join(dir, 'absent'))).toBe(false);
  });

  it('says to replace the file on disk when it is not writable', () => {
    if (process.getuid?.() === 0) return; // root writes through any mode
    installClientSecret(upload('installed', 'id-1'));
    chmodSync(dir, 0o500);
    try {
      expect(() => installClientSecret(upload('installed', 'id-1'))).toThrow(
        /is not writable here \(EACCES\); replace it on disk/,
      );
    } finally {
      chmodSync(dir, 0o700);
    }
  });
});

describe('revokeToken', () => {
  const tokens = path.join('tokens');
  const store = (label: string, value: object) => {
    mkdirSync(path.join(dir, tokens), { recursive: true });
    writeFileSync(path.join(dir, tokens, `${label}.json`), JSON.stringify(value));
  };
  // A refresh token with the characters URL encoding changes.
  const REFRESH = '1//0g-refresh/token+x';
  const ENCODED = encodeURIComponent(REFRESH);

  /** Answer every outbound request (gaxios calls `fetch` under Bun); the spy records each. */
  const google = (answer: () => Promise<Response>) =>
    spyOn(globalThis, 'fetch').mockImplementation((() => answer()) as never);

  it('posts the stored refresh token in a form body, never the URL, leaving the file', async () => {
    write({ installed: { client_id: 'id', client_secret: 'secret' } });
    store('work', { refresh_token: REFRESH, access_token: 'access' });
    const revoke = google(async () => new Response(''));
    await revokeToken('work');
    const [url, init] = revoke.mock.lastCall as unknown as [URL | string, RequestInit];
    expect(String(url)).toBe('https://oauth2.googleapis.com/revoke');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(init.body).toBe(`token=${ENCODED}`);
    store('access-only', { access_token: 'access' });
    await revokeToken('access-only');
    expect((revoke.mock.lastCall as unknown as [string, RequestInit])[1].body).toBe('token=access');
    expect(existsSync(path.join(dir, tokens, 'work.json'))).toBe(true);
  });

  it('refuses a token file with nothing to revoke, a missing one, and GOOGLE_MCP_TOKEN', async () => {
    write({ installed: { client_id: 'id', client_secret: 'secret' } });
    store('empty', { scope: 'x' });
    await expect(revokeToken('empty')).rejects.toThrow('empty has no stored token to revoke.');
    await expect(revokeToken('absent')).rejects.toThrow(/ENOENT/);
    process.env['GOOGLE_MCP_TOKEN'] = path.join(dir, tokens, 'empty.json');
    await expect(revokeToken('empty')).rejects.toThrow(/GOOGLE_MCP_TOKEN names one token file/);
  });

  it("passes Google's refusal through", async () => {
    write({ installed: { client_id: 'id', client_secret: 'secret' } });
    store('work', { refresh_token: REFRESH });
    google(async () => Response.json({ error: 'invalid_token' }, { status: 400 }));
    await expect(revokeToken('work')).rejects.toThrow('invalid_token');
  });

  it('keeps the token out of a transport error that names it', async () => {
    write({ installed: { client_id: 'id', client_secret: 'secret' } });
    store('work', { refresh_token: REFRESH });
    const formEncoded = new URLSearchParams({ token: REFRESH }).toString();
    // The shape node-fetch gives a failed request; this one also echoes the
    // token raw and form-encoded, and in a second parameter.
    google(async () => {
      throw new Error(
        `request to https://oauth2.googleapis.com/revoke?token=${ENCODED} failed, reason: getaddrinfo ENOTFOUND (sent ${REFRESH}; ${formEncoded}; refresh_token=${REFRESH.toUpperCase()})`,
      );
    });
    const failure = await revokeToken('work').then(
      () => undefined,
      (error: unknown) => error as Error,
    );
    expect(failure?.message).toBe(
      'request to https://oauth2.googleapis.com/revoke?token=[redacted] failed, reason: getaddrinfo ENOTFOUND (sent [redacted]; token=[redacted]; refresh_token=[redacted])',
    );
    expect(failure?.cause).toBeUndefined();
    for (const spelling of [REFRESH, ENCODED, formEncoded, REFRESH.toUpperCase()]) {
      expect(String(failure?.stack)).not.toContain(spelling);
    }
  });
});
