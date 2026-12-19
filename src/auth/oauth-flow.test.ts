import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { OAuth2Client } from 'google-auth-library';
import { runAuthFlow } from './oauth.js';

const ENV = ['GOOGLE_MCP_DIR', 'GOOGLE_MCP_CLIENT_SECRET', 'GOOGLE_MCP_TOKEN'] as const;
let dir: string;
const saved: Record<string, string | undefined> = {};
let errSpy: ReturnType<typeof spyOn>;
// The consent reads the granted Gmail address before saving; tests never reach Google.
let granted = 'me@example.com';
let profileSpy: ReturnType<typeof spyOn>;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'oauth-flow-'));
  writeFileSync(
    path.join(dir, 'client_secret.json'),
    JSON.stringify({ installed: { client_id: 'id', client_secret: 'secret' } }),
  );
  for (const k of ENV) saved[k] = process.env[k];
  process.env['GOOGLE_MCP_DIR'] = dir;
  process.env['GOOGLE_MCP_CLIENT_SECRET'] = path.join(dir, 'client_secret.json');
  process.env['GOOGLE_MCP_TOKEN'] = path.join(dir, 'token.json');
  errSpy = spyOn(console, 'error').mockImplementation(() => {});
  granted = 'me@example.com';
  profileSpy = spyOn(OAuth2Client.prototype, 'request').mockImplementation((async () => ({
    data: { emailAddress: granted },
  })) as never);
});

afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(dir, { recursive: true, force: true });
  errSpy.mockRestore();
  profileSpy.mockRestore();
});

function stateOf(authUrl: string): string {
  return new URL(authUrl).searchParams.get('state') ?? '';
}

/**
 * The consent URL is handed to `openBrowser` only after the async PKCE
 * challenge is generated, so tests must await the capture rather than read a
 * variable synchronously.
 */
function captureAuthUrl(): { url: Promise<string>; openBrowser: (u: string) => void } {
  let resolve!: (u: string) => void;
  const url = new Promise<string>((r) => {
    resolve = r;
  });
  return { url, openBrowser: resolve };
}

async function hitCallback(port: number, query: string): Promise<number> {
  for (let i = 0; i < 40; i++) {
    try {
      return (await fetch(`http://127.0.0.1:${port}/oauth2callback${query}`)).status;
    } catch {
      await new Promise((r) => setTimeout(r, 25));
    }
  }
  throw new Error('callback server never came up');
}

/**
 * A token exchange held open until `release()`; `started` resolves once the
 * flow has called it, so a test can act while the exchange is in flight.
 */
function heldExchange() {
  let release = () => {};
  let markStarted = () => {};
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const spy = spyOn(OAuth2Client.prototype, 'getToken').mockImplementation(
    (() =>
      new Promise((resolve) => {
        release = () => resolve({ tokens: { access_token: 'a', refresh_token: 'r' } });
        markStarted();
      })) as never,
  );
  return { spy, started, release: () => release() };
}

describe('runAuthFlow', () => {
  it('exchanges the code and writes a 0600 token', async () => {
    const spy = spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
      tokens: { access_token: 'a', refresh_token: 'r' },
    } as never);
    const { url, openBrowser } = captureAuthUrl();
    const flow = runAuthFlow('me@example.com', { port: 31731, openBrowser });
    const authUrl = await url;
    const status = await hitCallback(31731, `?code=fake&state=${stateOf(authUrl)}`);
    await flow;
    expect(status).toBe(200);
    expect(authUrl).toContain('code_challenge=');
    expect(authUrl).toContain('code_challenge_method=S256');
    const token = JSON.parse(readFileSync(path.join(dir, 'token.json'), 'utf8'));
    expect(token.refresh_token).toBe('r');
    expect(statSync(path.join(dir, 'token.json')).mode & 0o777).toBe(0o600);
    spy.mockRestore();
  });

  it('uses loginHint to prefill the consent account', async () => {
    const spy = spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
      tokens: { access_token: 'a', refresh_token: 'r' },
    } as never);
    granted = 'someone@gmail.com';
    const { url, openBrowser } = captureAuthUrl();
    const flow = runAuthFlow('personal', {
      port: 31734,
      openBrowser,
      loginHint: 'someone@gmail.com',
    });
    const authUrl = await url;
    await hitCallback(31734, `?code=fake&state=${stateOf(authUrl)}`);
    await flow;
    expect(authUrl).toContain('login_hint=someone%40gmail.com');
    spy.mockRestore();
  });

  it('refuses to save a consent given as another account than the pinned one', async () => {
    const spy = spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
      tokens: { access_token: 'a', refresh_token: 'r' },
    } as never);
    granted = 'intruder@example.com';
    const { url, openBrowser } = captureAuthUrl();
    const rejection = runAuthFlow('me@example.com', { port: 31738, openBrowser }).then<
      Error | undefined
    >(
      () => undefined,
      (e) => e,
    );
    const authUrl = await url;
    expect(await hitCallback(31738, `?code=fake&state=${stateOf(authUrl)}`)).toBe(500);
    expect((await rejection)?.message).toBe(
      'me@example.com is pinned to me@example.com, but consent was given as intruder@example.com; nothing was saved. Authorize again and choose me@example.com.',
    );
    expect(existsSync(path.join(dir, 'token.json'))).toBe(false);
    spy.mockRestore();
  });

  it('rejects when the callback has no code', async () => {
    const { url, openBrowser } = captureAuthUrl();
    const flow = runAuthFlow('acct', { port: 31732, openBrowser });
    const rejection = flow.then<Error | undefined>(
      () => undefined,
      (e) => e,
    );
    const authUrl = await url;
    const status = await hitCallback(31732, `?state=${stateOf(authUrl)}`);
    expect(status).toBe(400);
    expect((await rejection)?.message).toMatch(/No authorization code/);
  });

  it('rejects a callback whose state does not match (CSRF guard)', async () => {
    const flow = runAuthFlow('acct', { port: 31735, openBrowser: () => {} });
    const rejection = flow.then<Error | undefined>(
      () => undefined,
      (e) => e,
    );
    const status = await hitCallback(31735, '?code=attacker&state=wrong');
    expect(status).toBe(403);
    expect((await rejection)?.message).toMatch(/state mismatch/i);
  });

  it('passes the PKCE verifier to the token exchange', async () => {
    let got: unknown;
    const spy = spyOn(OAuth2Client.prototype, 'getToken').mockImplementation((async (
      opts: unknown,
    ) => {
      got = opts;
      return { tokens: { access_token: 'a', refresh_token: 'r' } };
    }) as never);
    const { url, openBrowser } = captureAuthUrl();
    const flow = runAuthFlow('acct', { port: 31736, openBrowser });
    const authUrl = await url;
    await hitCallback(31736, `?code=fake&state=${stateOf(authUrl)}`);
    await flow;
    expect((got as { code?: string }).code).toBe('fake');
    expect(typeof (got as { codeVerifier?: string }).codeVerifier).toBe('string');
    spy.mockRestore();
  });

  it('recreates a pre-existing loose token file at 0600', async () => {
    const spy = spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
      tokens: { access_token: 'a', refresh_token: 'r' },
    } as never);
    writeFileSync(path.join(dir, 'token.json'), '{}', { mode: 0o644 });
    const { url, openBrowser } = captureAuthUrl();
    const flow = runAuthFlow('acct', { port: 31741, openBrowser });
    const authUrl = await url;
    await hitCallback(31741, `?code=fake&state=${stateOf(authUrl)}`);
    await flow;
    expect(statSync(path.join(dir, 'token.json')).mode & 0o777).toBe(0o600);
    spy.mockRestore();
  });

  it('answers an unparseable absolute-form request target with 400 instead of crashing', async () => {
    const spy = spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
      tokens: { access_token: 'a', refresh_token: 'r' },
    } as never);
    const { url, openBrowser } = captureAuthUrl();
    const flow = runAuthFlow('acct', { port: 31742, openBrowser });
    const authUrl = await url;
    // fetch cannot send a proxy-style request line; write one raw.
    const statusLine = await new Promise<string>((resolve, reject) => {
      const socket = connect(31742, '127.0.0.1', () => {
        socket.write('GET http:// HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n');
      });
      socket.on('data', (chunk) => {
        resolve(chunk.toString('utf8').split('\r\n')[0] ?? '');
        socket.end();
      });
      socket.on('error', reject);
    });
    expect(statusLine).toContain('400');
    const status = await hitCallback(31742, `?code=fake&state=${stateOf(authUrl)}`);
    expect(status).toBe(200);
    await flow;
    spy.mockRestore();
  });

  it('answers non-callback paths with 404 and keeps the flow alive', async () => {
    const spy = spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
      tokens: { access_token: 'a', refresh_token: 'r' },
    } as never);
    const { url, openBrowser } = captureAuthUrl();
    const flow = runAuthFlow('acct', { port: 31740, openBrowser });
    const authUrl = await url;
    let favicon: Response | undefined;
    for (let i = 0; i < 40 && !favicon; i++) {
      favicon = await fetch('http://127.0.0.1:31740/favicon.ico').catch(() => undefined);
      if (!favicon) await new Promise((r) => setTimeout(r, 25));
    }
    expect(favicon?.status).toBe(404);
    const status = await hitCallback(31740, `?code=fake&state=${stateOf(authUrl)}`);
    expect(status).toBe(200);
    await flow;
    spy.mockRestore();
  });

  it('refuses to start when no PKCE challenge can be generated', async () => {
    const spy = spyOn(OAuth2Client.prototype, 'generateCodeVerifierAsync').mockResolvedValue({
      codeVerifier: 'v',
      codeChallenge: undefined,
    } as never);
    const rejection = runAuthFlow('acct', { port: 31739, openBrowser: () => {} }).then<
      Error | undefined
    >(
      () => undefined,
      (e) => e,
    );
    expect((await rejection)?.message).toMatch(/PKCE challenge/);
    spy.mockRestore();
  });

  it('prefers port 3000 when called with no options', async () => {
    const original = OAuth2Client.prototype.generateAuthUrl;
    let authUrl = '';
    const requested: unknown[] = [];
    // Record the preferred port, then bind a free one instead, so the test does
    // not depend on whether something on this machine already owns 3000.
    const listen = Server.prototype.listen;
    const binding = spyOn(Server.prototype, 'listen').mockImplementation(function (
      this: Server,
      ...args: unknown[]
    ) {
      requested.push(args[0]);
      if (args[0] === 3000) args[0] = 0;
      return Reflect.apply(listen, this, args);
    });
    // Stop at the consent URL: past it the defaults would open a real browser.
    const consent = spyOn(OAuth2Client.prototype, 'generateAuthUrl').mockImplementation(function (
      this: OAuth2Client,
      opts,
    ) {
      authUrl = original.call(this, opts);
      throw new Error('stopped at the consent URL');
    });
    try {
      const rejection = runAuthFlow('acct').then<Error | undefined>(
        () => undefined,
        (e) => e,
      );
      expect((await rejection)?.message).toBe('stopped at the consent URL');
      expect(requested).toEqual([3000]);
      const redirect = new URL(new URL(authUrl).searchParams.get('redirect_uri') ?? '');
      expect(redirect.hostname).toBe('127.0.0.1');
      expect(redirect.pathname).toBe('/oauth2callback');
      expect(errSpy).toHaveBeenCalledWith(
        `OAuth callback listening on 127.0.0.1:${redirect.port}.`,
      );
    } finally {
      consent.mockRestore();
      binding.mockRestore();
    }
  });

  it('rejects when the callback port is already in use', async () => {
    const blocker = createServer(() => {});
    await new Promise<void>((r) => blocker.listen(0, '127.0.0.1', r));
    const port = (blocker.address() as AddressInfo).port;
    try {
      const rejection = runAuthFlow('acct', { port, openBrowser: () => {} }).then<
        Error | undefined
      >(
        () => undefined,
        (e) => e,
      );
      expect((await rejection)?.message).toBe(
        `Callback port ${port} is already in use; choose another --port.`,
      );
    } finally {
      blocker.close();
    }
  });

  it('times out an abandoned consent and frees the port', async () => {
    const flow = runAuthFlow('acct', { port: 31737, openBrowser: () => {}, timeoutMs: 100 });
    const rejection = flow.then<Error | undefined>(
      () => undefined,
      (e) => e,
    );
    expect((await rejection)?.message).toMatch(/timed out/);
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(31737, '127.0.0.1', resolve));
    probe.close();
  });

  it('falls back from an occupied preferred port and uses the bound port in the redirect URI', async () => {
    const blocker = createServer();
    await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve));
    const occupiedPort = (blocker.address() as AddressInfo).port;
    // Exercise a real bind failure without depending on whether a dev server owns 3000.
    const listen = Server.prototype.listen;
    const binding = spyOn(Server.prototype, 'listen').mockImplementation(function (
      this: Server,
      ...args: unknown[]
    ) {
      if (args[0] === 3000) args[0] = occupiedPort;
      return Reflect.apply(listen, this, args);
    });
    try {
      const { url, openBrowser } = captureAuthUrl();
      const flow = runAuthFlow('acct', { openBrowser });
      const rejection = flow.catch((error: Error) => error);
      const authUrl = new URL(await url);
      const redirect = new URL(authUrl.searchParams.get('redirect_uri') ?? '');
      expect(redirect.hostname).toBe('127.0.0.1');
      expect(redirect.pathname).toBe('/oauth2callback');
      expect(Number(redirect.port)).toBeGreaterThan(0);
      expect(Number(redirect.port)).not.toBe(occupiedPort);
      expect(errSpy).toHaveBeenCalledWith(
        `OAuth callback listening on 127.0.0.1:${redirect.port}.`,
      );
      expect(await hitCallback(Number(redirect.port), '?state=wrong')).toBe(403);
      expect(await rejection).toBeInstanceOf(Error);
    } finally {
      binding.mockRestore();
      blocker.close();
    }
  });

  it('never falls back for a web client, whose redirect ports are registered', async () => {
    writeFileSync(
      path.join(dir, 'client_secret.json'),
      JSON.stringify({ web: { client_id: 'id', client_secret: 'secret' } }),
    );
    const blocker = createServer();
    await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve));
    const occupiedPort = (blocker.address() as AddressInfo).port;
    const requested: unknown[] = [];
    const listen = Server.prototype.listen;
    const binding = spyOn(Server.prototype, 'listen').mockImplementation(function (
      this: Server,
      ...args: unknown[]
    ) {
      requested.push(args[0]);
      if (args[0] === 3000) args[0] = occupiedPort;
      return Reflect.apply(listen, this, args);
    });
    const openBrowser = mock(() => {});
    try {
      const rejection = runAuthFlow('acct', { openBrowser }).then<Error | undefined>(
        () => undefined,
        (e) => e,
      );
      expect((await rejection)?.message).toBe(
        'Callback port 3000 is already in use; choose another --port.',
      );
      expect(requested).toEqual([3000]);
      expect(openBrowser).not.toHaveBeenCalled();
    } finally {
      binding.mockRestore();
      blocker.close();
    }
  });

  it('refuses port 0 for a web client before binding or opening a browser', async () => {
    writeFileSync(
      path.join(dir, 'client_secret.json'),
      JSON.stringify({ web: { client_id: 'id', client_secret: 'secret' } }),
    );
    const binding = spyOn(Server.prototype, 'listen');
    const openBrowser = mock(() => {});
    try {
      await expect(runAuthFlow('acct', { port: 0, openBrowser })).rejects.toThrow(
        'Port 0 picks a random callback port, which only a Desktop (installed) OAuth client accepts; pass a port registered as a redirect URI of this web client.',
      );
      expect(binding).not.toHaveBeenCalled();
      expect(openBrowser).not.toHaveBeenCalled();
    } finally {
      binding.mockRestore();
    }
  });

  it('surfaces other listen errors without opening a browser', async () => {
    const spy = spyOn(Server.prototype, 'listen').mockImplementation(function (this: Server) {
      queueMicrotask(() =>
        this.emit('error', Object.assign(new Error('listen denied'), { code: 'EACCES' })),
      );
      return this;
    });
    const openBrowser = mock(() => {});
    try {
      await expect(runAuthFlow('acct', { openBrowser })).rejects.toThrow('listen denied');
      expect(openBrowser).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('logs a failed browser open and keeps waiting for the callback', async () => {
    const spy = spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
      tokens: { access_token: 'a', refresh_token: 'r' },
    } as never);
    const { url, openBrowser: capture } = captureAuthUrl();
    try {
      const flow = runAuthFlow('acct', {
        port: 0,
        openBrowser: async (u) => {
          capture(u);
          throw new Error('browser failed');
        },
      });
      const authUrl = await url;
      const port = Number(new URL(new URL(authUrl).searchParams.get('redirect_uri') ?? '').port);
      expect(await hitCallback(port, `?code=fake&state=${stateOf(authUrl)}`)).toBe(200);
      await flow;
      expect(errSpy).toHaveBeenCalledWith(
        'Could not open a browser (browser failed); open the URL above instead.',
      );
    } finally {
      spy.mockRestore();
    }
  });

  it('refuses a second consent flow while one waits, and frees the lock when it ends', async () => {
    const spy = spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
      tokens: { access_token: 'a', refresh_token: 'r' },
    } as never);
    const lock = path.join(dir, 'tokens', '.auth.lock');
    try {
      const { url, openBrowser } = captureAuthUrl();
      const first = runAuthFlow('one', { port: 0, openBrowser });
      const authUrl = await url;
      const secondBrowser = mock(() => {});
      const second = runAuthFlow('two', { port: 0, openBrowser: secondBrowser }).then<
        Error | undefined
      >(
        () => undefined,
        (e) => e,
      );
      expect((await second)?.message).toStartWith(
        `Another authorization is in progress (pid ${process.pid} on ${os.hostname()}, since `,
      );
      expect(secondBrowser).not.toHaveBeenCalled();
      const port = Number(new URL(new URL(authUrl).searchParams.get('redirect_uri') ?? '').port);
      expect(await hitCallback(port, `?code=fake&state=${stateOf(authUrl)}`)).toBe(200);
      await first;
      expect(existsSync(lock)).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it('frees the lock when the flow fails', async () => {
    const rejection = runAuthFlow('acct', { port: 0, openBrowser: () => {}, timeoutMs: 50 }).then<
      Error | undefined
    >(
      () => undefined,
      (e) => e,
    );
    expect((await rejection)?.message).toMatch(/timed out/);
    expect(existsSync(path.join(dir, 'tokens', '.auth.lock'))).toBe(false);
  });

  it('answers a second callback with 409 while the first exchanges its code', async () => {
    const held = heldExchange();
    const { url, openBrowser } = captureAuthUrl();
    try {
      const flow = runAuthFlow('acct', { port: 0, openBrowser });
      const authUrl = await url;
      const port = Number(new URL(new URL(authUrl).searchParams.get('redirect_uri') ?? '').port);
      const first = hitCallback(port, `?code=fake&state=${stateOf(authUrl)}`);
      await held.started;
      expect(await hitCallback(port, '?code=attacker&state=wrong')).toBe(409);
      held.release();
      expect(await first).toBe(200);
      await flow;
      expect(JSON.parse(readFileSync(path.join(dir, 'token.json'), 'utf8')).refresh_token).toBe(
        'r',
      );
    } finally {
      held.spy.mockRestore();
    }
  });

  it('writes no token when the flow times out during the exchange', async () => {
    const held = heldExchange();
    const { url, openBrowser } = captureAuthUrl();
    try {
      const rejection = runAuthFlow('acct', { port: 0, openBrowser, timeoutMs: 300 }).then<
        Error | undefined
      >(
        () => undefined,
        (e) => e,
      );
      const authUrl = await url;
      const port = Number(new URL(new URL(authUrl).searchParams.get('redirect_uri') ?? '').port);
      const callback = hitCallback(port, `?code=fake&state=${stateOf(authUrl)}`);
      await held.started;
      expect((await rejection)?.message).toMatch(/timed out/);
      held.release();
      expect(await callback).toBe(410);
      expect(existsSync(path.join(dir, 'token.json'))).toBe(false);
    } finally {
      held.spy.mockRestore();
    }
  });

  it('rejects when the token exchange fails', async () => {
    const spy = spyOn(OAuth2Client.prototype, 'getToken').mockRejectedValue(
      new Error('bad code') as never,
    );
    const { url, openBrowser } = captureAuthUrl();
    const flow = runAuthFlow('acct', { port: 31733, openBrowser });
    const rejection = flow.then<Error | undefined>(
      () => undefined,
      (e) => e,
    );
    const authUrl = await url;
    const status = await hitCallback(31733, `?code=fake&state=${stateOf(authUrl)}`);
    expect(status).toBe(500);
    expect((await rejection)?.message).toContain('bad code');
    spy.mockRestore();
  });
});
