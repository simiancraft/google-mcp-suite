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

/** Answer the granted-address read with `address`, or fail it when undefined. */
function grantAs(address: string | undefined) {
  return spyOn(OAuth2Client.prototype, 'request').mockImplementation((async () => {
    if (address === undefined) throw new Error('Gmail API has not been used in project 1');
    return { data: { emailAddress: address } };
  }) as never);
}

function exchangeReturns(tokens: Record<string, string>) {
  return spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({ tokens } as never);
}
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

  it("prefills a pinned label's address, and refuses a hint for another before the lock", async () => {
    writeFileSync(
      path.join(dir, 'accounts.json'),
      JSON.stringify([{ label: 'work', email: 'Pinned@Example.com' }]),
    );
    const hintOf = (consent: { authUrl: string }) =>
      new URL(consent.authUrl).searchParams.get('login_hint');
    const bare = await startConsent({ account: 'work', redirect });
    expect(hintOf(bare)).toBe('Pinned@Example.com');
    bare.cancel();
    const same = await startConsent({ account: 'work', redirect, loginHint: 'pinned@example.com' });
    expect(hintOf(same)).toBe('Pinned@Example.com');
    same.cancel();
    await expect(
      startConsent({ account: 'work', redirect, loginHint: 'other@example.com' }),
    ).rejects.toThrow(
      'work is pinned to Pinned@Example.com, not other@example.com; nothing was started. Authorize it as Pinned@Example.com.',
    );
    await expect(
      startConsent({ account: 'me@example.com', redirect, loginHint: 'other@example.com' }),
    ).rejects.toThrow('me@example.com is pinned to me@example.com, not other@example.com');
    expect(existsSync(lockFile())).toBe(false);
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
    const spy = exchangeReturns({ access_token: 'a', refresh_token: 'r' });
    const profile = grantAs('X@Y.z');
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
      profile.mockRestore();
    }
  });

  it('writes through GOOGLE_MCP_TOKEN without a roster entry', async () => {
    const spy = exchangeReturns({ access_token: 'a', refresh_token: 'r' });
    const profile = grantAs('x@y.z');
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
      profile.mockRestore();
    }
  });

  it('pins an alias seen for the first time to the granted address', async () => {
    const spy = exchangeReturns({ access_token: 'a', refresh_token: 'r' });
    const profile = grantAs('granted@example.com');
    try {
      const consent = await startConsent({ account: 'work', redirect });
      expect(await consent.complete('code')).toBe('saved');
      expect(JSON.parse(readFileSync(path.join(dir, 'accounts.json'), 'utf8'))).toEqual([
        { label: 'work', email: 'granted@example.com' },
      ]);
    } finally {
      spy.mockRestore();
      profile.mockRestore();
    }
  });

  it('saves an unpinned alias unpinned when the address cannot be read', async () => {
    const spy = exchangeReturns({ access_token: 'a', refresh_token: 'r' });
    const profile = grantAs(undefined);
    try {
      const consent = await startConsent({ account: 'work', redirect });
      expect(await consent.complete('code')).toBe('saved');
      expect(existsSync(tokenFile('work'))).toBe(true);
      expect(existsSync(path.join(dir, 'accounts.json'))).toBe(false);
    } finally {
      spy.mockRestore();
      profile.mockRestore();
    }
  });

  it('refuses a pinned label whose granted address cannot be read or differs', async () => {
    const spy = exchangeReturns({ access_token: 'a', refresh_token: 'r' });
    writeFileSync(
      path.join(dir, 'accounts.json'),
      JSON.stringify([{ label: 'work', email: 'pinned@example.com' }]),
    );
    const unreadable = grantAs(undefined);
    try {
      const consent = await startConsent({ account: 'work', redirect });
      await expect(consent.complete('code')).rejects.toThrow(
        'Could not confirm that work was authorized as pinned@example.com (Gmail API has not been used in project 1); nothing was saved.',
      );
    } finally {
      unreadable.mockRestore();
    }
    const other = grantAs('other@example.com');
    try {
      const consent = await startConsent({ account: 'work', redirect });
      await expect(consent.complete('code')).rejects.toThrow(
        'work is pinned to pinned@example.com, but consent was given as other@example.com; nothing was saved. Authorize again and choose pinned@example.com.',
      );
      expect(existsSync(tokenFile('work'))).toBe(false);
    } finally {
      spy.mockRestore();
      other.mockRestore();
    }
  });

  it('saves nothing when the consent ends while the address is read', async () => {
    const spy = exchangeReturns({ access_token: 'a', refresh_token: 'r' });
    let consent: Awaited<ReturnType<typeof startConsent>> | undefined;
    const profile = spyOn(OAuth2Client.prototype, 'request').mockImplementation((async () => {
      consent?.cancel();
      return { data: { emailAddress: 'me@example.com' } };
    }) as never);
    try {
      consent = await startConsent({ account: 'me@example.com', redirect });
      expect(await consent.complete('code')).toBe('expired');
      expect(existsSync(tokenFile('me@example.com'))).toBe(false);
    } finally {
      spy.mockRestore();
      profile.mockRestore();
    }
  });

  it('refuses a response without a refresh token and keeps the previous token', async () => {
    const spy = exchangeReturns({ access_token: 'a' });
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
