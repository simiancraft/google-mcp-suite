/**
 * The browser-facing checks every setup request passes before routing: the
 * Host allow-list (DNS rebinding), the request method, the Origin of a state
 * change (CSRF), and the response headers every page carries.
 */
import type { IncomingMessage } from 'node:http';

/** Headers on every setup response, whatever the route or status. */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'content-security-policy':
    "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
};

/** The methods setup answers; everything else, `OPTIONS` included, is 405. */
export const METHODS = ['GET', 'HEAD', 'POST'] as const;

/**
 * Where the browser reached setup: the origin it sends on a state change,
 * and whether that origin is HTTPS (the `--setup-origin` behind a TLS proxy).
 */
export type Authority = { origin: string; secure: boolean };

export type HostVerdict =
  | { kind: 'allowed'; authority: Authority }
  | { kind: 'redirect'; location: string }
  | { kind: 'refused' };

const LOOPBACK_LITERAL = /^(?:127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/;
const LOCALHOST = /^localhost((?::\d{1,5})?)$/i;

/**
 * Judge a request's Host header. A loopback IP literal on any port is
 * allowed as `http://<host>`, so a remapped published port or an SSH tunnel
 * needs no flag: a rebinding page can put only a name it controls in Host,
 * never an IP literal. `localhost` is redirected to `127.0.0.1` so the
 * session cookie lives on one name. The `--setup-origin` authority is
 * allowed as that origin. Anything else is refused, as is more than one
 * Host header (proxies disagree on which one counts).
 */
export function judgeHost(req: IncomingMessage, setupOrigin: URL | undefined): HostVerdict {
  const hosts = req.rawHeaders.filter((_, i) => i % 2 === 0 && /^host$/i.test(_));
  const host = req.headers.host;
  if (hosts.length !== 1 || host === undefined) return { kind: 'refused' };
  if (LOOPBACK_LITERAL.test(host)) {
    return { kind: 'allowed', authority: { origin: `http://${host}`, secure: false } };
  }
  const localhost = LOCALHOST.exec(host);
  if (localhost) {
    return { kind: 'redirect', location: `http://127.0.0.1${localhost[1]}${req.url ?? '/'}` };
  }
  if (setupOrigin && host.toLowerCase() === setupOrigin.host) {
    return { kind: 'allowed', authority: { origin: setupOrigin.origin, secure: true } };
  }
  return { kind: 'refused' };
}

/**
 * Whether a state-changing request came from a page on `origin`: its Origin
 * header must equal it, or, when a browser sends no Origin, its
 * `Sec-Fetch-Site` must be `same-origin`. A request with neither is refused.
 */
export function sameOrigin(req: IncomingMessage, origin: string): boolean {
  const presented = req.headers.origin;
  if (presented !== undefined) return presented === origin;
  return req.headers['sec-fetch-site'] === 'same-origin';
}

/** Whether a POST body is an HTML form submission (`application/x-www-form-urlencoded`). */
export function isFormPost(req: IncomingMessage): boolean {
  const type = req.headers['content-type']?.split(';')[0]?.trim().toLowerCase();
  return type === 'application/x-www-form-urlencoded';
}

/**
 * Validate `--setup-origin`: an `https:` origin and nothing more (no path,
 * query, fragment, or credentials). Plain HTTP is refused: a loopback origin
 * needs no flag, and a non-loopback one would carry the login code and the
 * session cookie in clear text.
 */
export function parseSetupOrigin(raw: string): URL {
  let url: URL | undefined;
  try {
    url = new URL(raw);
  } catch {
    url = undefined;
  }
  if (url?.protocol !== 'https:' || url.origin !== raw.replace(/\/$/, '')) {
    throw new Error(
      `--setup-origin must be an https origin such as https://setup.example (loopback http origins need no flag), got ${JSON.stringify(raw)}`,
    );
  }
  return url;
}
