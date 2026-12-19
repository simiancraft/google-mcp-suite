import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { OAuth2Client } from 'google-auth-library';
import open from 'open';
import { z } from 'zod';
import { forGoogle } from '../lib/optionality.js';
import { errorMessage } from '../lib/utils/error.js';
import { readJsonFile } from '../lib/utils/json.js';
import { loadClientSecret, oauthClient } from './client.js';
import { loadConfig, resolveAccount, tokenPath } from './config.js';
import { AUTH_TIMEOUT_MS, startConsent } from './consent.js';

// The loopback IP literal, not `localhost` (RFC 8252 section 8.3, and Google's
// loopback guidance): name resolution is host-file-manipulable and can point
// `localhost` at ::1 where nothing listens.
const redirectUri = (port: number) => `http://127.0.0.1:${port}/oauth2callback`;

/**
 * The token fields the library refreshes from; everything else Google stores
 * in the file rides along untyped (the file is this suite's own write).
 */
const StoredToken = z.looseObject({
  access_token: z.string().optional(),
  refresh_token: z.string().optional(),
});

/**
 * Build an authenticated client for `account` (default: GOOGLE_MCP_ACCOUNT) from
 * its stored token. The library auto-refreshes the access token from the refresh
 * token as needed.
 */
export async function authorizedClient(account?: string): Promise<OAuth2Client> {
  const client = oauthClient(loadClientSecret(), redirectUri(3000));
  const config = loadConfig();
  const token = readJsonFile(tokenPath(resolveAccount(account, config), config), StoredToken);
  // forGoogle drops undefined-valued keys, reconciling zod's `?: T | undefined`
  // with the library's exactOptionalPropertyTypes-strict Credentials.
  client.setCredentials(forGoogle(token));
  return client;
}

/**
 * The shape gaxios gives an error when Google's token endpoint rejects a
 * refresh: `response.data.error` carries the OAuth 2.0 error code (RFC 6749
 * section 5.2). Typed on the response body, never on message text, so an
 * operation error that merely mentions "invalid_grant" cannot match.
 */
const TokenEndpointError = z.object({
  response: z.object({ data: z.object({ error: z.string() }) }),
});

/**
 * True when an error is Google's token endpoint refusing the stored refresh
 * token (`invalid_grant`: expired or revoked). No retry with the same client
 * can succeed, but a rebuild from disk heals the instance after a re-auth.
 * A false negative degrades to the plain error envelope; the shape check
 * makes a false positive structurally impossible.
 */
export function isInvalidGrant(error: unknown): boolean {
  const parsed = TokenEndpointError.safeParse(error);
  return parsed.success && parsed.data.response.data.error === 'invalid_grant';
}

/**
 * Run the browser consent flow for `account` and persist its token, through
 * `startConsent` (`./consent.ts`: the consent lock, offline access with the
 * consent prompt, state, PKCE, the timeout, and the atomic token write). This
 * function owns the loopback callback: it binds `127.0.0.1` once the lock is
 * held, so a concurrent flow fails fast instead of opening a second account
 * chooser. Every browser tab can fire requests at the loopback port (CORS
 * blocks reads, not sends), so only a callback carrying this flow's `state`
 * completes it, and only one callback may exchange its code: a later hit
 * answers 409, and an exchange that outlives the flow (timeout) writes
 * nothing and answers 410. With an `installed` client secret, a busy default
 * port falls back to a free loopback port; a `web` client never falls back
 * (its redirect ports are registered), and an explicit `port` must be free.
 * The bound port determines the redirect URI. A failed browser open is
 * logged, and the flow keeps waiting, since the consent URL is printed
 * first. `port`, `openBrowser`, and `timeoutMs` are injectable for testing;
 * the callback server and the lock are released on every exit path,
 * including an abandoned consent. `loginHint` prefills the Google account
 * chooser when the account label is not itself an email (e.g. a short alias
 * like `personal`).
 */
export async function runAuthFlow(
  account?: string,
  options: {
    port?: number;
    openBrowser?: (url: string) => unknown;
    loginHint?: string;
    timeoutMs?: number;
  } = {},
): Promise<void> {
  let port = options.port ?? 3000;
  const openBrowser = options.openBrowser ?? open;
  const timeoutMs = options.timeoutMs ?? AUTH_TIMEOUT_MS;
  const acct = resolveAccount(account);
  // Read before binding: the secret's kind decides whether a busy port may fall back.
  const secret = loadClientSecret();
  if (options.port === 0 && secret.kind !== 'installed') {
    // Google accepts a web client's registered redirect URIs only, so a random
    // port would fail at consent with redirect_uri_mismatch; fail here instead.
    throw new Error(
      'Port 0 picks a random callback port, which only a Desktop (installed) OAuth client accepts; pass a port registered as a redirect URI of this web client.',
    );
  }
  const server = createServer();
  const listen = (preferred: number) =>
    new Promise<void>((resolve, reject) => {
      const onError = (error: NodeJS.ErrnoException) => {
        server.off('listening', onListening);
        reject(error);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      // Loopback only: never expose the consent callback to the LAN.
      server.listen(preferred, '127.0.0.1');
    });
  try {
    const consent = await startConsent({
      account: acct,
      secret,
      timeoutMs,
      ...(options.loginHint ? { loginHint: options.loginHint } : {}),
      redirect: async () => {
        try {
          await listen(port);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
          if (options.port !== undefined || secret.kind !== 'installed') {
            throw new Error(`Callback port ${port} is already in use; choose another --port.`);
          }
          await listen(0);
        }
        port = (server.address() as AddressInfo).port;
        console.error(`OAuth callback listening on 127.0.0.1:${port}.`);
        return redirectUri(port);
      },
    });
    server.on('request', async (req, res) => {
      // Absolute-form request targets reach req.url verbatim, and an
      // unparseable one (proxy-style "GET http:// HTTP/1.1") would throw in
      // the URL constructor; answer 400 rather than crash the flow on an
      // unhandled rejection.
      let requested: URL;
      try {
        requested = new URL(req.url ?? '/', consent.redirectUri);
      } catch {
        res.writeHead(400);
        res.end();
        return;
      }
      if (requested.pathname !== '/oauth2callback') {
        // Browsers probe for favicons; answer rather than leave sockets hanging.
        res.writeHead(404);
        res.end();
        return;
      }
      if (!consent.accepting()) {
        res.writeHead(409);
        res.end('This authorization is already being completed.');
        return;
      }
      const params = requested.searchParams;
      if (params.get('state') !== consent.state) {
        res.writeHead(403);
        res.end('State mismatch.');
        consent.cancel(new Error('OAuth state mismatch; possible CSRF.'));
        return;
      }
      const code = params.get('code');
      if (!code) {
        res.writeHead(400);
        res.end('No authorization code provided.');
        consent.cancel(new Error('No authorization code provided.'));
        return;
      }
      try {
        const outcome = await consent.complete(code);
        if (outcome === 'saved') {
          res.writeHead(200);
          res.end(`Authorized ${acct}. You can close this window.`);
        } else {
          // `busy` cannot reach here: accepting() was checked in this same
          // turn. `expired`: the flow timed out and released the lock while
          // the exchange ran, so nothing was written.
          res.writeHead(410);
          res.end('This authorization timed out; rerun doctor auth.');
        }
      } catch {
        res.writeHead(500);
        res.end('Authentication failed.');
      }
    });
    server.on('error', consent.cancel);
    console.error(`Visit this URL to authorize ${acct}:\n${consent.authUrl}`);
    // The URL is already printed, so a failed open is not a dead end: log it
    // and keep waiting for the callback.
    Promise.resolve()
      .then(() => openBrowser(consent.authUrl))
      .catch((error: unknown) => {
        console.error(
          `Could not open a browser (${errorMessage(error)}); open the URL above instead.`,
        );
      });
    await consent.done;
  } finally {
    server.close();
  }
}
