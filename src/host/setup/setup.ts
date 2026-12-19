/**
 * The setup listener: an opt-in second HTTP server in the host process, on its
 * own port, where an operator signs in with a code from the host's log and
 * sees the OAuth client and the accounts. It never shares a port, a
 * credential, or a cookie with the MCP listener.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { removeAccount } from '../../auth/accounts.js';
import { clientSummary, installClientSecret, revokeToken } from '../../auth/client.js';
import { isValidAccount } from '../../auth/config.js';
import { allStatuses } from '../../auth/status.js';
import { errorMessage } from '../../lib/utils/error.js';
import { sameSecret } from '../../lib/utils/secret.js';
import { readBody } from '../body.js';
import { CALLBACK_PATH, type Consents, consents, type Reply } from './consent.js';
import {
  type Authority,
  isFormPost,
  judgeHost,
  METHODS,
  SECURITY_HEADERS,
  sameOrigin,
} from './guard.js';
import { loginPage, messagePage, removePage, STYLE, type Status, statusPage } from './pages.js';
import { type Entropy, type Gate, gate, type Session } from './session.js';

/** The largest form body setup reads; the OAuth client JSON is the biggest field. */
export const MAX_FORM_BYTES = 64 * 1024;
/** The largest OAuth client JSON accepted; a console download is well under 1 KiB. */
export const MAX_CLIENT_BYTES = 16 * 1024;

export type SetupOptions = {
  /** Interface to bind; 127.0.0.1 unless the listener is published from a container. */
  hostname: string;
  port: number;
  /** The HTTPS origin a TLS proxy serves setup on, from `--setup-origin`. */
  origin?: URL;
  /** Where setup writes login codes and sign-in attempts; defaults to stderr. */
  log?: (line: string) => void;
  /** Clock and randomness; injected by tests. */
  entropy?: Entropy;
  /**
   * Close an account's live MCP sessions; returns how many (the host's
   * `closeAccount`). Setup calls it after it saves a consent for the account
   * or removes it, so no session keeps a token that was replaced or deleted.
   */
  closeSessions?: (label: string) => number;
};

export type Setup = {
  /** The address to open in a browser on this machine (or its published or tunnelled port). */
  url: string;
  port: number;
  close: () => Promise<void>;
};

type Visit = {
  req: IncomingMessage;
  res: ServerResponse;
  authority: Authority;
  path: string;
  query: URLSearchParams;
  form: URLSearchParams;
  session: Session | undefined;
  cookieId: string | undefined;
};

function cookieName(authority: Authority): string {
  // The __Host- prefix makes a browser refuse the cookie unless it is Secure,
  // host-only, and Path=/, which only an HTTPS origin can satisfy.
  return authority.secure ? '__Host-gms_setup' : 'gms_setup';
}

function readCookie(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

function cookie(authority: Authority, value: string, maxAgeSeconds: number): string {
  const secure = authority.secure ? '; Secure' : '';
  return `${cookieName(authority)}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSeconds}${secure}`;
}

function send(
  res: ServerResponse,
  status: number,
  body: string,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'content-type': 'text/html; charset=utf-8',
    ...headers,
  });
  res.end(body);
}

function text(
  res: ServerResponse,
  status: number,
  body: string,
  headers: Record<string, string> = {},
) {
  send(res, status, body, { 'content-type': 'text/plain; charset=utf-8', ...headers });
}

function see(res: ServerResponse, location: string, headers: Record<string, string> = {}): void {
  send(res, 303, '', { location, ...headers });
}

function reply(res: ServerResponse, { status, body, location }: Reply): void {
  send(res, status, body, location === undefined ? {} : { location });
}

/** The status page's model, read fresh from disk on every request. */
function status(session: Session, waiting: string | undefined): Status {
  let client: Status['client'];
  let clientError: string | undefined;
  try {
    client = clientSummary();
  } catch (error) {
    clientError = errorMessage(error);
  }
  return {
    csrf: session.csrf,
    client,
    ...(clientError === undefined ? {} : { clientError }),
    accounts: allStatuses(Date.now()),
    ...(waiting === undefined ? {} : { waiting }),
  };
}

export async function setup(options: SetupOptions): Promise<Setup> {
  const { hostname, origin } = options;
  const log = options.log ?? ((line: string) => console.error(line));
  const sessions: Gate = gate(options.entropy);
  let port = options.port;
  const closeSessions = options.closeSessions ?? (() => 0);
  const pending: Consents = consents({ port: () => port, log, closeSessions });

  function signIn(r: Visit): void {
    const peer = r.req.socket.remoteAddress ?? 'unknown';
    const result = sessions.login(r.form.get('code') ?? '');
    if (result.kind === 'limited') {
      log(`google-mcp-host setup: sign-in from ${peer} refused; too many attempts`);
      send(
        r.res,
        429,
        loginPage({ text: 'Too many attempts; wait a minute and try again.', error: true }),
        { 'retry-after': String(result.retryAfterSeconds) },
      );
      return;
    }
    if (result.kind === 'wrong') {
      log(`google-mcp-host setup: sign-in from ${peer} refused; wrong or expired code`);
      send(
        r.res,
        403,
        loginPage({
          text: 'That code is wrong or has expired. Reload this page for a new one if the last was used or is older than 10 minutes.',
          error: true,
        }),
      );
      return;
    }
    if (result.replaced) pending.cancel('A new sign-in ended the session that started it.');
    log(
      `google-mcp-host setup: signed in from ${peer}${result.replaced ? '; the previous session ended' : ''}`,
    );
    see(r.res, '/', { 'set-cookie': cookie(r.authority, result.id, 60 * 60) });
  }

  function loginForm(r: Visit): void {
    const code = sessions.mint();
    if (code !== undefined) {
      log(
        `google-mcp-host setup: login code ${code} (single use; expires in 10 minutes; requested from ${r.req.socket.remoteAddress ?? 'unknown'})`,
      );
    }
    send(r.res, 200, loginPage());
  }

  /** Signed-in POST routes; each has already passed the session and CSRF checks. */
  const actions: Record<string, (r: Visit, session: Session) => void | Promise<void>> = {
    '/logout': (r) => {
      pending.cancel('Signed out of setup.');
      sessions.logout(r.cookieId);
      see(r.res, '/', { 'set-cookie': cookie(r.authority, '', 0) });
    },
    '/consent': async (r, session) =>
      reply(r.res, await pending.start(r.form, session, r.authority)),
    '/client': (r) => {
      const raw = r.form.get('client') ?? '';
      if (Buffer.byteLength(raw) > MAX_CLIENT_BYTES) {
        send(
          r.res,
          413,
          messagePage('Not installed', {
            text: 'That is too large for an OAuth client JSON.',
            error: true,
          }),
        );
        return;
      }
      let result: ReturnType<typeof installClientSecret>;
      try {
        result = installClientSecret(raw);
      } catch (error) {
        send(r.res, 400, messagePage('Not installed', { text: errorMessage(error), error: true }));
        return;
      }
      log(
        `google-mcp-host setup: ${result.action} OAuth client ${result.client.clientId} (${result.client.kind})`,
      );
      send(
        r.res,
        200,
        messagePage(result.action === 'installed' ? 'Installed' : 'Rotated', {
          text:
            result.action === 'installed'
              ? `Installed the ${result.client.kind} client ${result.client.clientId}; authorize an account next.`
              : `Rotated the secret of client ${result.client.clientId}; saved tokens stay issued against the same client.`,
        }),
      );
    },
    '/remove': async (r) => {
      const label = r.form.get('label') ?? '';
      const revoke = r.form.get('revoke') === 'yes';
      if (!isValidAccount(label)) {
        send(
          r.res,
          400,
          messagePage('Not removed', { text: 'That is not an account label.', error: true }),
        );
        return;
      }
      if (revoke) {
        try {
          await revokeToken(label);
        } catch (error) {
          send(
            r.res,
            502,
            messagePage('Not removed', {
              text: `Google did not confirm the revocation (${errorMessage(error)}); nothing was removed, so it can be tried again.`,
              error: true,
            }),
          );
          return;
        }
      }
      let removed: ReturnType<typeof removeAccount>;
      try {
        removed = removeAccount(label);
      } catch (error) {
        send(r.res, 409, messagePage('Not removed', { text: errorMessage(error), error: true }));
        return;
      }
      const closed = closeSessions(label);
      const done = [
        revoke ? 'revoked at Google' : 'not revoked',
        removed.token ? 'token deleted' : 'no token file',
        removed.listed ? 'roster entry dropped' : 'not in the roster file',
        `${closed} session${closed === 1 ? '' : 's'} closed`,
      ].join('; ');
      log(`google-mcp-host setup: removed ${label} (${done})`);
      send(r.res, 200, messagePage('Removed', { text: `Removed ${label}: ${done}.` }));
    },
    '/consent/cancel': (r) => {
      pending.cancel('Cancelled from the setup page.');
      see(r.res, '/');
    },
  };

  /** Signed-in pages; a visitor without a session gets the login form instead. */
  const views: Record<string, (r: Visit, session: Session) => void> = {
    '/': (r, session) => send(r.res, 200, statusPage(status(session, pending.waitingFor(session)))),
    '/consent': (r, session) => reply(r.res, pending.view(session)),
    '/remove': (r, session) => {
      const label = r.query.get('label') ?? '';
      if (!isValidAccount(label)) {
        send(
          r.res,
          400,
          messagePage('Not found', { text: 'That is not an account label.', error: true }),
        );
        return;
      }
      send(r.res, 200, removePage(label, session.csrf));
    },
  };

  async function route(r: Visit): Promise<void> {
    const { req, res, path, session } = r;
    if (req.method !== 'POST') {
      const view = views[path];
      if (path === '/style.css') {
        send(res, 200, STYLE, { 'content-type': 'text/css; charset=utf-8' });
      } else if (path === CALLBACK_PATH) {
        reply(res, pending.callback(r.query));
      } else if (!view) {
        send(res, 404, messagePage('Not found', { text: 'There is no such page.', error: true }));
      } else if (session) {
        view(r, session);
      } else {
        loginForm(r);
      }
      return;
    }
    if (path === '/login') {
      signIn(r);
      return;
    }
    // The confirm form carries the consent's state instead of a CSRF token.
    if (path === '/consent/complete') {
      reply(res, await pending.complete(r.form, session, r.authority));
      return;
    }
    const action = actions[path];
    if (!action) {
      send(res, 404, messagePage('Not found', { text: 'There is no such page.', error: true }));
      return;
    }
    if (!session) {
      send(res, 401, loginPage({ text: 'Sign in first.', error: true }));
      return;
    }
    if (!sameSecret(r.form.get('csrf') ?? '', session.csrf)) {
      send(
        res,
        403,
        messagePage('Refused', { text: 'The form was stale; reload and try again.', error: true }),
      );
      return;
    }
    await action(r, session);
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const verdict = judgeHost(req, origin);
    if (verdict.kind === 'redirect' && (req.method === 'GET' || req.method === 'HEAD')) {
      send(res, 307, '', { location: verdict.location });
      return;
    }
    if (verdict.kind !== 'allowed') {
      text(
        res,
        403,
        'Setup answers only on a loopback address such as http://127.0.0.1:<port>/, or on its --setup-origin.\n',
      );
      return;
    }
    const { authority } = verdict;
    if (!(METHODS as readonly string[]).includes(req.method ?? '')) {
      text(res, 405, 'Method not allowed\n', { allow: METHODS.join(', ') });
      return;
    }
    // An absolute-form target reaches req.url verbatim, and one that does
    // not parse ("GET http:// HTTP/1.1") is the client's error.
    let target: URL;
    try {
      target = new URL(req.url ?? '/', 'http://setup');
    } catch {
      text(res, 400, 'Bad request: the request target is not a URL\n');
      return;
    }
    let form = new URLSearchParams();
    if (req.method === 'POST') {
      if (!sameOrigin(req, authority.origin)) {
        text(res, 403, 'Refused: the request did not come from the setup page.\n');
        return;
      }
      if (!isFormPost(req)) {
        text(res, 415, 'Expected an HTML form (application/x-www-form-urlencoded)\n');
        return;
      }
      const body = await readBody(req, MAX_FORM_BYTES);
      if (body === null) {
        // As on the MCP listener: an aborted request gets no answer, and an
        // oversized one gets its 413 and the socket closes instead of
        // reading the rest.
        if (req.destroyed) return;
        text(res, 413, 'Form too large\n');
        req.destroy();
        return;
      }
      form = new URLSearchParams(body);
    }
    const cookieId = readCookie(req, cookieName(authority));
    await route({
      req,
      res,
      authority,
      path: target.pathname,
      query: target.searchParams,
      form,
      session: sessions.session(cookieId),
      cookieId,
    });
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      log(`google-mcp-host setup: ${req.method} ${req.url}: ${errorMessage(error)}`);
      if (!res.headersSent) {
        send(
          res,
          500,
          messagePage('Error', {
            text: 'Something went wrong; the host log has the details.',
            error: true,
          }),
        );
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, hostname, () => {
      server.off('error', reject);
      resolve();
    });
  });
  port = (server.address() as AddressInfo).port;
  // A browser reaches setup only through a loopback address or the origin.
  const url = origin?.origin ?? `http://${hostname === '::1' ? '[::1]' : '127.0.0.1'}:${port}`;
  log(
    `google-mcp-host setup: listening on ${hostname}:${port}; open ${url}/ (or the address this port is published or tunnelled to) and sign in with the code printed here`,
  );

  return {
    url,
    port,
    close: () =>
      new Promise<void>((resolve) => {
        pending.cancel('The host is stopping.');
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
