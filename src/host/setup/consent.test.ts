import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { OAuth2Client } from 'google-auth-library';
import { loadConfig, tokenPath } from '../../auth/config.js';
import { startConsent } from '../../auth/consent.js';
import { fakeCredentials } from '../../lib/testing/fake-credentials.js';
import {
  CALLBACK_PATH,
  CONSENT_TIMEOUT_MS,
  type Consents,
  consents,
  googleError,
  redirectFor,
} from './consent.js';
import type { Authority } from './guard.js';
import type { Session } from './session.js';

const loopback: Authority = { origin: 'http://127.0.0.1:8766', secure: false };
const proxied: Authority = { origin: 'https://setup.example', secure: true };

describe('redirectFor', () => {
  it('returns to the page on a loopback origin, for both kinds', () => {
    for (const kind of ['installed', 'web'] as const) {
      expect(redirectFor(kind, loopback, 8766)).toEqual({
        uri: 'http://127.0.0.1:8766/oauth2callback',
        paste: false,
      });
    }
  });

  it('behind HTTPS, returns a web client to the origin and pastes for a Desktop client', () => {
    expect(redirectFor('web', proxied, 8766)).toEqual({
      uri: 'https://setup.example/oauth2callback',
      paste: false,
    });
    expect(redirectFor('installed', proxied, 9100)).toEqual({
      uri: 'http://127.0.0.1:9100/oauth2callback',
      paste: true,
    });
  });
});

describe('googleError', () => {
  it('maps documented codes and echoes nothing else', () => {
    expect(googleError('access_denied')).toBe("Consent was declined on Google's screen.");
    for (const code of ['<script>', 'toString', '__proto__', '']) {
      expect(googleError(code)).toBe('Google returned an error this page does not recognize.');
    }
  });
});

const session = (key: string): Session => ({ key, csrf: `csrf-${key}`, started: 0, lastSeen: 0 });
const mine = session('mine');
const theirs = session('theirs');
const form = (fields: Record<string, string>) => new URLSearchParams(fields);

let restore: () => void;
let lines: string[];
/** Accounts whose live sessions the slot closed, in order. */
let closed: string[];
let slot: Consents;

const options = (timeoutMs?: number) => ({
  port: () => 8766,
  log: (l: string) => lines.push(l),
  closeSessions: (label: string) => {
    closed.push(label);
    return 2;
  },
  ...(timeoutMs === undefined ? {} : { timeoutMs }),
});

beforeEach(() => {
  restore = fakeCredentials('existing');
  lines = [];
  closed = [];
  slot = consents(options());
  spyOn(OAuth2Client.prototype, 'request').mockResolvedValue({
    data: { emailAddress: 'me@example.com' },
  } as never);
  spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
    tokens: { access_token: 'new-access', refresh_token: 'new-refresh' },
  } as never);
});

afterEach(() => {
  slot.cancel('test over');
  mock.restore();
  restore();
});

/** Start a consent for `label` and return its state. */
async function begin(label = 'work', extra: Record<string, string> = {}): Promise<string> {
  const started = await slot.start(form({ label, ...extra }), mine, loopback);
  expect(started).toEqual({ status: 303, body: '', location: '/consent' });
  const page = slot.view(mine);
  const href = /href="([^"]+)" rel="noreferrer"/.exec(page.body)?.[1] ?? '';
  return new URL(href.replace(/&amp;/g, '&')).searchParams.get('state') ?? '';
}

describe('consents', () => {
  it('refuses a bad label, a bad email, and a missing client', async () => {
    expect((await slot.start(form({ label: '../x' }), mine, loopback)).status).toBe(400);
    expect((await slot.start(form({}), mine, loopback)).status).toBe(400);
    const email = await slot.start(form({ label: 'work', email: 'not an email' }), mine, loopback);
    expect(email.status).toBe(400);
    expect(email.body).toContain('not an email is not an email address.');
    rmSync(loadConfig().clientSecretPath);
    const missing = await slot.start(form({ label: 'work' }), mine, loopback);
    expect(missing.status).toBe(409);
    expect(missing.body).toContain('Install an OAuth client first');
  });

  it('starts one consent, shows it only to its session, and refuses a second', async () => {
    const state = await begin('work', { email: 'me@example.com' });
    expect(state).toMatch(/^[0-9a-f]{32}$/);
    expect(lines).toEqual([
      'google-mcp-host setup: authorizing work (redirect http://127.0.0.1:8766/oauth2callback)',
    ]);
    expect(slot.waitingFor(mine)).toBe('work');
    expect(slot.waitingFor(theirs)).toBeUndefined();
    const page = slot.view(mine);
    expect(page.status).toBe(200);
    expect(page.body).toContain('login_hint=me%40example.com');
    expect(page.body).toContain('<code>http://127.0.0.1:8766/oauth2callback</code>');
    expect(page.body).not.toContain('A web client must list');
    expect(slot.view(theirs)).toEqual({ status: 303, body: '', location: '/' });
    const second = await slot.start(form({ label: 'other' }), mine, loopback);
    expect(second.status).toBe(409);
    expect(second.body).toContain('An authorization for work is already waiting');
  });

  it("prefills a pinned label's address, and refuses another before linking to Google", async () => {
    writeFileSync(
      path.join(loadConfig().dir, 'accounts.json'),
      JSON.stringify([{ label: 'work', email: 'pinned@example.com' }]),
    );
    const other = await slot.start(
      form({ label: 'work', email: 'other@example.com' }),
      mine,
      loopback,
    );
    expect(other.status).toBe(409);
    expect(other.body).toContain(
      'work is pinned to pinned@example.com, not other@example.com; nothing was started.',
    );
    expect(slot.waitingFor(mine)).toBeUndefined();
    await begin('work');
    expect(slot.view(mine).body).toContain('login_hint=pinned%40example.com');
  });

  it('refuses to start while the doctor holds the consent lock', async () => {
    const doctor = await startConsent({ account: 'cli', redirect: async () => 'http://x' });
    try {
      const busy = await slot.start(form({ label: 'work' }), mine, loopback);
      expect(busy.status).toBe(409);
      expect(busy.body).toContain('Another authorization is in progress');
    } finally {
      doctor.cancel();
    }
  });

  it('renders the callback as an inert form carrying only state, code, and error', () => {
    const page = slot.callback(
      new URLSearchParams({ state: 's"1', code: 'c<2', scope: 'x', other: 'y' }),
    ).body;
    expect(page).toContain('<input type="hidden" name="state" value="s&quot;1">');
    expect(page).toContain('<input type="hidden" name="code" value="c&lt;2">');
    expect(page).not.toContain('name="scope"');
    expect(page).toContain('action="/consent/complete"');
  });

  it('completes from the confirm form: saves the token and the pin, then is one-shot', async () => {
    const state = await begin('work', { email: 'me@example.com' });
    expect(closed).toEqual([]);
    const done = await slot.complete(form({ state, code: 'the-code' }), mine, loopback);
    expect(done.status).toBe(200);
    expect(done.body).toContain(
      'work is authorized; 2 sessions on the previous token closed; the host serves it on its next session.',
    );
    expect(closed).toEqual(['work']);
    expect(JSON.parse(readFileSync(tokenPath('work'), 'utf8')).refresh_token).toBe('new-refresh');
    const roster = JSON.parse(readFileSync(path.join(loadConfig().dir, 'accounts.json'), 'utf8'));
    expect(roster).toContainEqual({ label: 'work', email: 'me@example.com' });
    await Bun.sleep(0);
    expect(lines.at(-1)).toBe('google-mcp-host setup: authorized work');
    expect(slot.waitingFor(mine)).toBeUndefined();
    const replay = await slot.complete(form({ state, code: 'the-code' }), mine, loopback);
    expect(replay.status).toBe(410);
    expect(closed).toEqual(['work']);
  });

  it('completes from a pasted address', async () => {
    const state = await begin('me@example.com');
    const pasted = `http://127.0.0.1:8766${CALLBACK_PATH}?state=${state}&code=pasted&scope=x`;
    const done = await slot.complete(form({ url: ` ${pasted} ` }), mine, loopback);
    expect(done.status).toBe(200);
    expect(existsSync(tokenPath('me@example.com'))).toBe(true);
  });

  it('refuses an unparsable paste, another session, a wrong state, and a missing code', async () => {
    const state = await begin();
    expect((await slot.complete(form({ url: 'not a url' }), mine, loopback)).status).toBe(400);
    const other = await slot.complete(form({ state, code: 'c' }), theirs, loopback);
    expect(other.status).toBe(403);
    expect(other.body).toContain('started in another session');
    const forged = await slot.complete(form({ state: 'f'.repeat(32), code: 'c' }), mine, loopback);
    expect(forged.status).toBe(403);
    const noCode = await slot.complete(form({ state }), mine, loopback);
    expect(noCode.status).toBe(400);
    expect(noCode.body).toContain('carries no authorization code');
    // None of those spent the consent.
    expect((await slot.complete(form({ state, code: 'c' }), mine, loopback)).status).toBe(200);
  });

  it('hands the address back to a browser that is not signed in', async () => {
    const state = await begin();
    const reply = await slot.complete(form({ state, code: 'c', extra: 'x' }), undefined, loopback);
    expect(reply.status).toBe(401);
    expect(reply.body).toContain(
      `value="http://127.0.0.1:8766/oauth2callback?state=${state}&amp;code=c"`,
    );
    expect(slot.waitingFor(mine)).toBe('work');
  });

  it("ends the consent on Google's error, after checking state", async () => {
    const state = await begin();
    const forged = await slot.complete(
      form({ state: 'x', error: 'access_denied' }),
      mine,
      loopback,
    );
    expect(forged.status).toBe(403);
    expect(slot.waitingFor(mine)).toBe('work');
    const denied = await slot.complete(form({ state, error: 'access_denied' }), mine, loopback);
    expect(denied.status).toBe(400);
    expect(denied.body).toContain('Consent was declined');
    expect(closed).toEqual([]);
    await Bun.sleep(0);
    expect(lines.at(-1)).toBe(
      "google-mcp-host setup: authorization of work ended: Consent was declined on Google's screen.",
    );
    expect(slot.waitingFor(mine)).toBeUndefined();
  });

  it('reports a failed exchange and frees the slot', async () => {
    spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
      tokens: { access_token: 'only-access' },
    } as never);
    const state = await begin();
    const failed = await slot.complete(form({ state, code: 'c' }), mine, loopback);
    expect(failed.status).toBe(400);
    expect(failed.body).toContain('Google returned no refresh token for work');
    expect(existsSync(tokenPath('work'))).toBe(false);
    expect(closed).toEqual([]);
    expect((await slot.start(form({ label: 'work' }), mine, loopback)).status).toBe(303);
  });

  it('reports an exchange that outlived the consent', async () => {
    slot = consents(options(30));
    spyOn(OAuth2Client.prototype, 'getToken').mockImplementation((async () => {
      await Bun.sleep(60);
      return { tokens: { access_token: 'a', refresh_token: 'r' } };
    }) as never);
    const state = await begin();
    const late = await slot.complete(form({ state, code: 'c' }), mine, loopback);
    expect(late.status).toBe(410);
    expect(late.body).toContain('expired');
    expect(closed).toEqual([]);
    expect(lines.at(-1)).toContain('ended: Authorization timed out after 30ms');
  });

  it('drops a consent that timed out before anyone finished it', async () => {
    slot = consents(options(20));
    const state = await begin();
    await Bun.sleep(40);
    expect(slot.view(mine).status).toBe(303);
    expect((await slot.complete(form({ state, code: 'c' }), mine, loopback)).status).toBe(410);
  });

  it('shows the web-client note and paste mode where they apply', async () => {
    const view = (authority: Authority) => {
      slot.cancel('next');
      return slot.start(form({ label: 'work' }), mine, authority).then(() => slot.view(mine).body);
    };
    writeFileSync(
      loadConfig().clientSecretPath,
      JSON.stringify({ web: { client_id: 'web-id', client_secret: 'web-secret' } }),
    );
    expect(await view(loopback)).toContain('A web client must list this exact redirect URI');
    writeFileSync(
      loadConfig().clientSecretPath,
      JSON.stringify({ installed: { client_id: 'id', client_secret: 'secret' } }),
    );
    const paste = await view(proxied);
    expect(paste).toContain('<code>http://127.0.0.1:8766/oauth2callback</code>, where');
    expect(paste).toContain('that is expected');
  });

  it('cancel ends the waiting consent and is a no-op without one', async () => {
    slot.cancel('nothing waiting');
    await begin();
    slot.cancel('Cancelled from the setup page.');
    await Bun.sleep(0);
    expect(lines.at(-1)).toBe(
      'google-mcp-host setup: authorization of work ended: Cancelled from the setup page.',
    );
    expect(slot.waitingFor(mine)).toBeUndefined();
    expect(CONSENT_TIMEOUT_MS).toBe(10 * 60_000);
  });
});
