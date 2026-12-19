import { afterAll, afterEach, beforeAll, describe, expect, it, mock, spyOn } from 'bun:test';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { connect as netConnect } from 'node:net';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { OAuth2Client } from 'google-auth-library';
import { loadConfig } from '../../auth/config.js';
import { createServer as createMcpServer } from '../../lib/server.js';
import { fakeCredentials } from '../../lib/testing/fake-credentials.js';
import { host } from '../host.js';
import { SECURITY_HEADERS } from './guard.js';
import { MAX_FORM_BYTES, type Setup, type SetupOptions, setup } from './setup.js';

type Reply = { status: number; headers: IncomingHttpHeaders; body: string };
type Call = {
  method?: string;
  path?: string;
  headers?: Record<string, string>;
  body?: string;
};

let restore: () => void;
beforeAll(() => {
  restore = fakeCredentials('work');
});
afterAll(() => restore());

const running: Setup[] = [];
afterEach(async () => {
  for (const s of running.splice(0)) await s.close();
  mock.restore();
});

async function start(options: Partial<SetupOptions> = {}): Promise<Setup & { lines: string[] }> {
  const lines: string[] = [];
  const s = await setup({ hostname: '127.0.0.1', port: 0, log: (l) => lines.push(l), ...options });
  running.push(s);
  return Object.assign(s, { lines });
}

function call(port: number, { method = 'GET', path = '/', headers = {}, body }: Call = {}) {
  return new Promise<Reply>((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        headers: { host: `127.0.0.1:${port}`, ...headers },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          text += chunk;
        });
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text }),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

/** A form POST from the setup page itself. */
function post(s: Setup, path: string, fields: Record<string, string>, headers = {}) {
  return call(s.port, {
    method: 'POST',
    path,
    headers: {
      origin: `http://127.0.0.1:${s.port}`,
      'content-type': 'application/x-www-form-urlencoded',
      ...headers,
    },
    body: new URLSearchParams(fields).toString(),
  });
}

function loggedCode(lines: string[]): string {
  const minted = lines.filter((l) => l.includes('login code'));
  const match = /login code ([A-Z2-7-]+) /.exec(minted[minted.length - 1] ?? '');
  if (!match?.[1]) throw new Error(`no code in ${lines.join('\n')}`);
  return match[1];
}

/** Sign in and return the session cookie and the page's CSRF token. */
async function signIn(s: Setup & { lines: string[] }): Promise<{ cookie: string; csrf: string }> {
  await call(s.port);
  const login = await post(s, '/login', { code: loggedCode(s.lines) });
  expect(login.status).toBe(303);
  const cookie = (login.headers['set-cookie']?.[0] ?? '').split(';')[0] as string;
  const page = await call(s.port, { headers: { cookie } });
  const csrf = /name="csrf" value="([^"]+)"/.exec(page.body)?.[1];
  if (!csrf) throw new Error('no csrf token on the status page');
  return { cookie, csrf };
}

describe('setup listener', () => {
  it('logs where to open it and how to sign in', async () => {
    const s = await start();
    expect(s.url).toBe(`http://127.0.0.1:${s.port}`);
    expect(s.lines[0]).toContain(`listening on 127.0.0.1:${s.port}; open ${s.url}/`);
    const behindProxy = await start({ origin: new URL('https://setup.example') });
    expect(behindProxy.url).toBe('https://setup.example');
  });

  it('writes to stderr by default', async () => {
    const err = spyOn(console, 'error').mockImplementation(() => {});
    try {
      running.push(await setup({ hostname: '127.0.0.1', port: 0 }));
      expect(err).toHaveBeenCalledWith(expect.stringContaining('google-mcp-host setup: listening'));
    } finally {
      err.mockRestore();
    }
  });

  it('fails to start on a port in use', async () => {
    const taken = createServer();
    await new Promise<void>((resolve) => taken.listen(0, '127.0.0.1', resolve));
    try {
      const port = (taken.address() as AddressInfo).port;
      await expect(setup({ hostname: '127.0.0.1', port, log: () => {} })).rejects.toMatchObject({
        code: 'EADDRINUSE',
      });
    } finally {
      taken.close();
    }
  });

  it('sends every security header on every route and status', async () => {
    const s = await start();
    const session = await signIn(s);
    const replies = await Promise.all([
      call(s.port),
      call(s.port, { method: 'HEAD' }),
      call(s.port, { path: '/style.css' }),
      call(s.port, { path: '/nope' }),
      call(s.port, { headers: { cookie: session.cookie } }),
      call(s.port, { headers: { host: 'evil.example' } }),
      call(s.port, { headers: { host: `localhost:${s.port}` } }),
      call(s.port, { method: 'OPTIONS' }),
      post(s, '/login', { code: 'WRONG' }),
      post(s, '/logout', { csrf: 'stale' }, { cookie: session.cookie }),
      post(s, '/nope', {}),
      call(s.port, { method: 'POST', path: '/login', body: 'code=x' }),
      post(s, '/login', {}, { 'content-type': 'application/json' }),
    ]);
    expect(replies.map((r) => r.status)).toEqual([
      200, 200, 200, 404, 200, 403, 307, 405, 403, 403, 404, 403, 415,
    ]);
    for (const reply of replies) {
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        expect({ status: reply.status, [name]: reply.headers[name] }).toEqual({
          status: reply.status,
          [name]: value,
        });
      }
      expect(reply.headers['access-control-allow-origin']).toBeUndefined();
      expect(reply.body).not.toContain('<script');
    }
  });

  it('serves the stylesheet as CSS', async () => {
    const s = await start();
    const css = await call(s.port, { path: '/style.css' });
    expect(css.headers['content-type']).toBe('text/css; charset=utf-8');
    expect(css.body).toContain('font-family');
  });

  it('mints one login code, logs it once, and never puts it on a page', async () => {
    const s = await start();
    const first = await call(s.port);
    await call(s.port);
    const minted = s.lines.filter((l) => l.includes('login code'));
    expect(minted).toHaveLength(1);
    expect(minted[0]).toContain('requested from 127.0.0.1');
    expect(first.body).toContain('action="/login"');
    expect(first.body).not.toContain(loggedCode(s.lines));
  });

  it('signs in with the code, then shows the status page without any secret', async () => {
    const s = await start();
    await call(s.port);
    const login = await post(s, '/login', { code: loggedCode(s.lines) });
    expect(login.status).toBe(303);
    expect(login.headers.location).toBe('/');
    const setCookie = login.headers['set-cookie']?.[0] ?? '';
    expect(setCookie).toMatch(
      /^gms_setup=[\w-]+; HttpOnly; SameSite=Strict; Path=\/; Max-Age=3600$/,
    );
    expect(s.lines.at(-1)).toBe('google-mcp-host setup: signed in from 127.0.0.1');

    const page = await call(s.port, { headers: { cookie: setCookie.split(';')[0] as string } });
    expect(page.status).toBe(200);
    expect(page.body).toContain('<code>fake-id</code>');
    expect(page.body).toContain('<code>work</code>');
    expect(page.body).not.toContain('fake-secret');
    expect(page.body).not.toContain('fake-refresh');
    expect(page.body).not.toContain('fake-access');
  });

  it('refuses a wrong code without spending the right one, and logs the attempt', async () => {
    const s = await start();
    await call(s.port);
    const wrong = await post(s, '/login', { code: 'AAAA-BBBB' });
    expect(wrong.status).toBe(403);
    expect(wrong.body).toContain('That code is wrong or has expired.');
    expect(wrong.headers['set-cookie']).toBeUndefined();
    expect(s.lines.at(-1)).toBe(
      'google-mcp-host setup: sign-in from 127.0.0.1 refused; wrong or expired code',
    );
    expect((await post(s, '/login', { code: loggedCode(s.lines) })).status).toBe(303);
  });

  it('answers 429 with Retry-After once the minute budget is spent', async () => {
    const s = await start();
    await call(s.port);
    for (let i = 0; i < 5; i += 1) await post(s, '/login', { code: 'WRONG' });
    const limited = await post(s, '/login', { code: loggedCode(s.lines) });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(s.lines.at(-1)).toContain('refused; too many attempts');
  });

  it('logs when a new sign-in ends the previous session', async () => {
    const s = await start();
    const first = await signIn(s);
    await signIn(s);
    expect(s.lines.at(-1)).toContain('the previous session ended');
    const stale = await call(s.port, { headers: { cookie: first.cookie } });
    expect(stale.body).toContain('action="/login"');
  });

  it('signs out only with the CSRF token, and clears the cookie', async () => {
    const s = await start();
    const { cookie, csrf } = await signIn(s);
    const stale = await post(s, '/logout', { csrf: 'nope' }, { cookie });
    expect(stale.status).toBe(403);
    expect(stale.body).toContain('The form was stale');
    const out = await post(s, '/logout', { csrf }, { cookie });
    expect(out.status).toBe(303);
    expect(out.headers['set-cookie']?.[0]).toBe(
      'gms_setup=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0',
    );
    const after = await call(s.port, { headers: { cookie } });
    expect(after.body).toContain('action="/login"');
  });

  it('asks for a sign-in before any signed-in action, and 404s unknown ones', async () => {
    const s = await start();
    const anonymous = await post(s, '/logout', { csrf: 'x' });
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toContain('Sign in first.');
    expect((await post(s, '/nope', {})).status).toBe(404);
    expect((await call(s.port, { path: '/admin' })).status).toBe(404);
  });

  it('refuses other names, redirects localhost reads, and refuses localhost writes', async () => {
    const s = await start();
    const evil = await call(s.port, { headers: { host: 'evil.example' } });
    expect(evil.status).toBe(403);
    expect(evil.headers['content-type']).toBe('text/plain; charset=utf-8');
    const read = await call(s.port, { path: '/x', headers: { host: `localhost:${s.port}` } });
    expect(read.status).toBe(307);
    expect(read.headers.location).toBe(`http://127.0.0.1:${s.port}/x`);
    const write = await post(s, '/login', { code: 'x' }, { host: `localhost:${s.port}` });
    expect(write.status).toBe(403);
  });

  /** Send `head` as a raw HTTP request (no client normalizes it); resolves the whole reply. */
  function raw(port: number, head: string) {
    return new Promise<string>((resolve) => {
      let text = '';
      const socket = netConnect(port, '127.0.0.1', () => socket.write(head));
      socket.on('data', (chunk) => {
        text += chunk.toString();
      });
      socket.on('end', () => resolve(text));
    });
  }

  it('refuses a request with two Host headers', async () => {
    const s = await start();
    const reply = await raw(
      s.port,
      `GET / HTTP/1.1\r\nHost: 127.0.0.1:${s.port}\r\nHost: evil.example\r\nConnection: close\r\n\r\n`,
    );
    expect(reply).toStartWith('HTTP/1.1 403');
  });

  it('answers a target that is not a URL with 400, and bad percent-encoding with 404', async () => {
    const s = await start();
    const head = (target: string) =>
      `GET ${target} HTTP/1.1\r\nHost: 127.0.0.1:${s.port}\r\nConnection: close\r\n\r\n`;
    const absolute = await raw(s.port, head('http://'));
    expect(absolute).toStartWith('HTTP/1.1 400');
    expect(absolute).toContain('the request target is not a URL');
    expect(absolute).toContain("default-src 'none'");
    expect(await raw(s.port, head('/%E0%A4%A'))).toStartWith('HTTP/1.1 404');
    expect(s.lines.filter((l) => l.includes('GET http://') || l.includes('%E0'))).toEqual([]);
  });

  it('refuses a POST from another origin or none, and accepts Sec-Fetch-Site same-origin', async () => {
    const s = await start();
    await call(s.port);
    const code = loggedCode(s.lines);
    const foreign = await post(s, '/login', { code }, { origin: 'http://127.0.0.1:1' });
    expect(foreign.status).toBe(403);
    expect(foreign.body).toContain('did not come from the setup page');
    const bare = await call(s.port, {
      method: 'POST',
      path: '/login',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `code=${code}`,
    });
    expect(bare.status).toBe(403);
    const fetchMetadata = await call(s.port, {
      method: 'POST',
      path: '/login',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'sec-fetch-site': 'same-origin',
      },
      body: `code=${code}`,
    });
    expect(fetchMetadata.status).toBe(303);
  });

  it('refuses other methods, other media types, and oversized forms', async () => {
    const s = await start();
    for (const method of ['OPTIONS', 'PUT', 'DELETE']) {
      const reply = await call(s.port, { method });
      expect(reply.status).toBe(405);
      expect(reply.headers.allow).toBe('GET, HEAD, POST');
    }
    expect((await post(s, '/login', {}, { 'content-type': 'multipart/form-data' })).status).toBe(
      415,
    );
    const big = await post(s, '/login', { code: 'x'.repeat(MAX_FORM_BYTES) });
    expect(big.status).toBe(413);
  });

  /** A form POST to /login that declares `length` bytes; the caller writes the body. */
  function partialForm(port: number, length: number) {
    return httpRequest({
      host: '127.0.0.1',
      port,
      method: 'POST',
      path: '/login',
      headers: {
        host: `127.0.0.1:${port}`,
        origin: `http://127.0.0.1:${port}`,
        'content-type': 'application/x-www-form-urlencoded',
        'content-length': String(length),
        connection: 'keep-alive',
      },
    });
  }

  it('answers an oversized form with 413 and closes it before the client finishes', async () => {
    const s = await start();
    const status = await new Promise<number>((resolve, reject) => {
      let responseStatus = 0;
      const req = partialForm(s.port, MAX_FORM_BYTES * 16);
      req.on('response', (res) => {
        res.resume();
        responseStatus = res.statusCode ?? 0;
      });
      req.on('socket', (socket) => socket.once('close', () => resolve(responseStatus)));
      req.on('error', reject);
      req.write('x'.repeat(MAX_FORM_BYTES + 1));
    });
    expect(status).toBe(413);
  });

  it('keeps serving after a client aborts a partial form', async () => {
    const s = await start();
    await new Promise<void>((resolve) => {
      const req = partialForm(s.port, 1000);
      req.on('error', () => {});
      req.on('close', resolve);
      req.write('code=');
      setTimeout(() => req.destroy(), 20);
    });
    expect((await call(s.port)).status).toBe(200);
    expect(s.lines.filter((l) => l.includes('POST /login'))).toEqual([]);
  });

  it('uses a Secure __Host- cookie and the https origin behind a TLS proxy', async () => {
    const s = await start({ origin: new URL('https://setup.example') });
    await call(s.port, { headers: { host: 'setup.example' } });
    const code = loggedCode(s.lines);
    const plain = await post(s, '/login', { code }, { host: 'setup.example' });
    expect(plain.status).toBe(403);
    const login = await post(
      s,
      '/login',
      { code },
      { host: 'setup.example', origin: 'https://setup.example' },
    );
    expect(login.status).toBe(303);
    expect(login.headers['set-cookie']?.[0]).toMatch(
      /^__Host-gms_setup=[\w-]+; HttpOnly; SameSite=Strict; Path=\/; Max-Age=3600; Secure$/,
    );
  });

  it('shows an unreadable client file as an error on the status page', async () => {
    const s = await start();
    const { cookie } = await signIn(s);
    const secretPath = loadConfig().clientSecretPath;
    writeFileSync(secretPath, JSON.stringify({ installed: { client_id: 'only-id' } }));
    try {
      const page = await call(s.port, { headers: { cookie } });
      expect(page.status).toBe(200);
      expect(page.body).toContain('Invalid OAuth client secret');
      writeFileSync(secretPath, 'x{"installed":{"client_secret":"do-not-show"}}');
      const broken = await call(s.port, { headers: { cookie } });
      expect(broken.body).toContain('client_secret.json is not valid JSON.');
      expect(broken.body).not.toContain('do-not-show');
    } finally {
      writeFileSync(
        secretPath,
        JSON.stringify({ installed: { client_id: 'fake-id', client_secret: 'fake-secret' } }),
      );
    }
  });

  it('answers 500 and logs the error when a page cannot be built', async () => {
    const s = await start();
    const { cookie } = await signIn(s);
    const roster = path.join(loadConfig().dir, 'accounts.json');
    writeFileSync(roster, '{"not": "an array"}');
    try {
      const page = await call(s.port, { headers: { cookie } });
      expect(page.status).toBe(500);
      expect(page.body).toContain('Something went wrong');
      expect(s.lines.at(-1)).toBe(
        'google-mcp-host setup: GET /: accounts.json must be an array of { label, email? }.',
      );
    } finally {
      writeFileSync(roster, '[{"label": "work"}]');
    }
  });

  describe('authorizing an account', () => {
    function stubGoogle() {
      spyOn(OAuth2Client.prototype, 'request').mockResolvedValue({
        data: { emailAddress: 'new@example.com' },
      } as never);
      spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
        tokens: { access_token: 'new-access', refresh_token: 'new-refresh' },
      } as never);
    }

    /** Start a consent for `label`; returns the session and the consent's state. */
    async function begin(s: Setup & { lines: string[] }, label = 'new') {
      const session = await signIn(s);
      const started = await post(
        s,
        '/consent',
        { csrf: session.csrf, label, email: 'new@example.com' },
        { cookie: session.cookie },
      );
      expect(started.status).toBe(303);
      expect(started.headers.location).toBe('/consent');
      const page = await call(s.port, { path: '/consent', headers: { cookie: session.cookie } });
      const href = /href="([^"]+)" rel="noreferrer"/.exec(page.body)?.[1] ?? '';
      const state = new URL(href.replace(/&amp;/g, '&')).searchParams.get('state') ?? '';
      return { ...session, state };
    }

    it('starts, confirms on the callback, and saves the account', async () => {
      stubGoogle();
      const closed: string[] = [];
      const s = await start({
        closeSessions: (label) => {
          closed.push(label);
          return 1;
        },
      });
      const { cookie, state } = await begin(s);
      const status = await call(s.port, { headers: { cookie } });
      expect(status.body).toContain('An authorization for <code>new</code> is waiting.');
      const landing = await call(s.port, { path: `/oauth2callback?state=${state}&code=the-code` });
      expect(landing.status).toBe(200);
      expect(landing.body).toContain('Finish authorizing');
      expect(closed).toEqual([]);
      const done = await post(s, '/consent/complete', { state, code: 'the-code' }, { cookie });
      expect(done.status).toBe(200);
      expect(done.body).toContain('new is authorized; 1 session on the previous token closed');
      expect(closed).toEqual(['new']);
      const after = await call(s.port, { headers: { cookie } });
      expect(after.body).toContain('<code>new</code>');
      expect(after.body).toContain('new@example.com');
      expect(after.body).not.toContain('new-refresh');
      expect(after.body).toContain('action="/consent"');
    });

    it("closes the host's live sessions for the account, so their clients start again", async () => {
      stubGoogle();
      const mcp = await host({
        services: {
          echo: (account) =>
            createMcpServer({ name: 'echo', operations: {}, client: async () => ({}) }, account),
        },
        accounts: () => ['new', 'work'],
        port: 0,
        log: () => {},
      });
      const clients: Client[] = [];
      const connect = async (account: string) => {
        const client = new Client({ name: 'test-client', version: '0' });
        const transport = new StreamableHTTPClientTransport(new URL(`${mcp.url}/${account}/echo`));
        await client.connect(transport as unknown as Transport);
        clients.push(client);
        return client;
      };
      try {
        const s = await start({ closeSessions: mcp.closeAccount });
        const before = await connect('new');
        const other = await connect('work');
        const { cookie, state } = await begin(s);
        const done = await post(s, '/consent/complete', { state, code: 'the-code' }, { cookie });
        expect(done.body).toContain('new is authorized; 1 session on the previous token closed');
        await Bun.sleep(10);
        expect(mcp.sessions()).toBe(1);
        // The closed session's id now answers 404; a new session opens on the saved token.
        await expect(before.ping()).rejects.toThrow('Session not found; initialize a new one');
        await other.ping();
        await (await connect('new')).ping();
      } finally {
        await Promise.all(clients.map((client) => client.close()));
        await mcp.close();
      }
    });

    it('hands a browser without a session the address, and finishes from a paste', async () => {
      stubGoogle();
      const s = await start();
      const { cookie, state } = await begin(s);
      const elsewhere = await post(s, '/consent/complete', { state, code: 'c' });
      expect(elsewhere.status).toBe(401);
      const done = await post(
        s,
        '/consent/complete',
        { url: `http://127.0.0.1:${s.port}/oauth2callback?state=${state}&code=c` },
        { cookie },
      );
      expect(done.status).toBe(200);
    });

    it('cancels from the page, on sign-out, on a new sign-in, and on close', async () => {
      const s = await start();
      const first = await begin(s);
      const cancelled = await post(
        s,
        '/consent/cancel',
        { csrf: first.csrf },
        { cookie: first.cookie },
      );
      expect(cancelled.status).toBe(303);
      expect(s.lines.at(-1)).toContain('ended: Cancelled from the setup page.');

      const second = await begin(s);
      await post(s, '/logout', { csrf: second.csrf }, { cookie: second.cookie });
      expect(s.lines.at(-1)).toContain('ended: Signed out of setup.');

      await begin(s);
      await signIn(s);
      expect(s.lines.some((l) => l.includes('ended: A new sign-in ended the session'))).toBe(true);

      const third = await begin(s, 'last');
      expect(third.state).not.toBe('');
      await s.close();
      running.splice(running.indexOf(s), 1);
      await Bun.sleep(0);
      expect(s.lines.at(-1)).toContain('authorization of last ended: The host is stopping.');
    });

    it('sends a visitor without a session to the login form, not the consent page', async () => {
      const s = await start();
      const page = await call(s.port, { path: '/consent' });
      expect(page.body).toContain('action="/login"');
    });
  });

  describe('installing the OAuth client', () => {
    const upload = (id: string, secret = 'new-secret') =>
      JSON.stringify({ installed: { client_id: id, client_secret: secret, project_id: 'proj' } });

    it('installs into an empty install, then rotates the same client', async () => {
      const s = await start();
      const { cookie, csrf } = await signIn(s);
      const secretPath = loadConfig().clientSecretPath;
      rmSync(secretPath);
      const empty = await call(s.port, { headers: { cookie } });
      expect(empty.body).toContain('No OAuth client is installed yet.');
      expect(empty.body).toContain('Install client');
      const installed = await post(s, '/client', { csrf, client: upload('id-new') }, { cookie });
      expect(installed.status).toBe(200);
      expect(installed.body).toContain('Installed the installed client id-new');
      expect(s.lines.at(-1)).toBe(
        'google-mcp-host setup: installed OAuth client id-new (installed)',
      );
      const rotated = await post(
        s,
        '/client',
        { csrf, client: upload('id-new', 'rotated') },
        { cookie },
      );
      expect(rotated.body).toContain('Rotated the secret of client id-new');
      const page = await call(s.port, { headers: { cookie } });
      expect(page.body).toContain('<code>proj</code>');
      expect(page.body).toContain('Rotate secret');
      expect(page.body).not.toContain('rotated');
      writeFileSync(
        secretPath,
        JSON.stringify({ installed: { client_id: 'fake-id', client_secret: 'fake-secret' } }),
      );
    });

    it('refuses a different client, junk, and an oversized paste', async () => {
      const s = await start();
      const { cookie, csrf } = await signIn(s);
      const other = await post(s, '/client', { csrf, client: upload('someone-else') }, { cookie });
      expect(other.status).toBe(400);
      expect(other.body).toContain('A different OAuth client is installed (fake-id)');
      const junk = await post(s, '/client', { csrf, client: '{"installed":{}}' }, { cookie });
      expect(junk.status).toBe(400);
      const big = await post(s, '/client', { csrf, client: 'x'.repeat(16 * 1024 + 1) }, { cookie });
      expect(big.status).toBe(413);
      const page = await call(s.port, { headers: { cookie } });
      expect(page.body).toContain('<code>fake-id</code>');
    });
  });

  describe('removing an account', () => {
    const tokenFile = (label: string) => path.join(loadConfig().tokensDir, `${label}.json`);
    const seed = (label: string, token = `refresh-${label}`) =>
      writeFileSync(tokenFile(label), JSON.stringify({ refresh_token: token }));
    /**
     * Answer the host's outbound requests (gaxios calls `fetch` under Bun;
     * these tests reach setup through node:http); the spy records each.
     */
    const google = (answer: () => Promise<Response>) =>
      spyOn(globalThis, 'fetch').mockImplementation((() => answer()) as never);

    it('shows both ways to remove, with the project-wide warning', async () => {
      const s = await start();
      const { cookie, csrf } = await signIn(s);
      const status = await call(s.port, { headers: { cookie } });
      expect(status.body).toContain('<a href="/remove?label=work">Remove</a>');
      const page = await call(s.port, { path: '/remove?label=work', headers: { cookie } });
      expect(page.status).toBe(200);
      expect(page.body).toContain('Forget here');
      expect(page.body).toContain('every OAuth client in that project');
      expect(page.body).toContain(`value="${csrf}"`);
      expect(page.body).toContain('name="revoke" value="yes"');
      const bad = await call(s.port, { path: '/remove?label=..%2Fx', headers: { cookie } });
      expect(bad.status).toBe(400);
    });

    it('forgets here: deletes the token, drops the roster entry, and closes sessions', async () => {
      const closed: string[] = [];
      const s = await start({
        closeSessions: (label) => {
          closed.push(label);
          return 2;
        },
      });
      const { cookie, csrf } = await signIn(s);
      seed('gone');
      const roster = path.join(loadConfig().dir, 'accounts.json');
      writeFileSync(roster, JSON.stringify([{ label: 'work' }, { label: 'gone' }]));
      const revoke = google(async () => new Response(''));
      const reply = await post(s, '/remove', { csrf, label: 'gone' }, { cookie });
      expect(reply.status).toBe(200);
      expect(reply.body).toContain(
        'Removed gone: not revoked; token deleted; roster entry dropped; 2 sessions closed.',
      );
      expect(revoke).not.toHaveBeenCalled();
      expect(closed).toEqual(['gone']);
      expect(existsSync(tokenFile('gone'))).toBe(false);
      expect(JSON.parse(readFileSync(roster, 'utf8'))).toEqual([{ label: 'work' }]);
      expect(s.lines.at(-1)).toBe(
        'google-mcp-host setup: removed gone (not revoked; token deleted; roster entry dropped; 2 sessions closed)',
      );
    });

    it('revokes at Google first, and removes nothing when Google refuses', async () => {
      const s = await start();
      const { cookie, csrf } = await signIn(s);
      seed('revoked');
      const revoke = google(async () => Response.json({ error: 'invalid_token' }, { status: 400 }));
      const refused = await post(
        s,
        '/remove',
        { csrf, label: 'revoked', revoke: 'yes' },
        { cookie },
      );
      expect(refused.status).toBe(502);
      expect(refused.body).toContain('Google did not confirm the revocation (invalid_token)');
      expect(existsSync(tokenFile('revoked'))).toBe(true);
      revoke.mockImplementation((async () => new Response('')) as never);
      const done = await post(s, '/remove', { csrf, label: 'revoked', revoke: 'yes' }, { cookie });
      expect(done.status).toBe(200);
      expect(done.body).toContain(
        'revoked at Google; token deleted; not in the roster file; 0 sessions closed',
      );
      const [url, init] = revoke.mock.lastCall as unknown as [URL | string, RequestInit];
      expect(String(url)).toBe('https://oauth2.googleapis.com/revoke');
      expect(init.body).toBe('token=refresh-revoked');
      expect(existsSync(tokenFile('revoked'))).toBe(false);
    });

    it('keeps the token off the 502 page when the revocation request fails', async () => {
      const s = await start();
      const { cookie, csrf } = await signIn(s);
      const token = '1//0g-live/refresh+token';
      seed('unreachable', token);
      // The message node-fetch gives a request that never reached Google.
      google(async () => {
        throw new Error(
          `request to https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)} failed, reason: getaddrinfo ENOTFOUND oauth2.googleapis.com`,
        );
      });
      const refused = await post(
        s,
        '/remove',
        { csrf, label: 'unreachable', revoke: 'yes' },
        { cookie },
      );
      expect(refused.status).toBe(502);
      expect(refused.body).toContain('?token=[redacted] failed, reason: getaddrinfo ENOTFOUND');
      for (const spelling of [token, encodeURIComponent(token)]) {
        expect(refused.body).not.toContain(spelling);
      }
      expect(existsSync(tokenFile('unreachable'))).toBe(true);
    });

    it('refuses a bad label, and removal while an authorization holds the lock', async () => {
      const s = await start();
      const { cookie, csrf } = await signIn(s);
      expect((await post(s, '/remove', { csrf, label: '' }, { cookie })).status).toBe(400);
      const started = await post(s, '/consent', { csrf, label: 'pending' }, { cookie });
      expect(started.status).toBe(303);
      seed('locked');
      const busy = await post(s, '/remove', { csrf, label: 'locked' }, { cookie });
      expect(busy.status).toBe(409);
      expect(busy.body).toContain('Another authorization is in progress');
      expect(existsSync(tokenFile('locked'))).toBe(true);
    });
  });
});
