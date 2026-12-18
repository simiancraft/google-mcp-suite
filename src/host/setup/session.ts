/**
 * Who may use the setup page. A visitor without a session is shown a login
 * form and, when no unexpired code exists, the host mints a single-use login
 * code and writes it once to its own log; whoever can read the host's log can
 * sign in. A correct code becomes a server-side session held in memory (a
 * restart ends it), named by a cookie and paired with a CSRF token.
 *
 * - Codes carry 128 random bits, live 10 minutes, and are spent only by a
 *   successful login, so wrong guesses cannot lock the operator out.
 * - Attempts share one budget of 5 a minute: behind Docker's NAT every peer
 *   has the same address, so a per-address limit would be no limit.
 * - One session at a time, 15 minutes idle and 1 hour at most; a new login
 *   ends the old one.
 * - Session ids are stored only as SHA-256 digests.
 */
import { createHash, randomBytes } from 'node:crypto';
import { sameSecret } from '../../lib/utils/secret.js';

export const CODE_TTL_MS = 10 * 60_000;
export const SESSION_IDLE_MS = 15 * 60_000;
export const SESSION_MAX_MS = 60 * 60_000;
export const ATTEMPTS_PER_MINUTE = 5;

/** Clock and randomness, injected so tests control time and values. */
export type Entropy = { now: () => number; random: (bytes: number) => Buffer };

const SYSTEM: Entropy = { now: Date.now, random: randomBytes };

/** A live session: `key` names it to other modules without exposing its cookie value. */
export type Session = { key: string; csrf: string; started: number; lastSeen: number };

export type Login =
  | { kind: 'ok'; id: string; csrf: string; replaced: boolean }
  | { kind: 'wrong' }
  | { kind: 'limited'; retryAfterSeconds: number };

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** RFC 4648 base32 without padding, so a code survives being read aloud or retyped. */
function base32(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

/** What a person may type for a code: case, spaces, and dashes do not matter. */
function normalizeCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z2-7]/g, '');
}

const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export type Gate = {
  /**
   * Mint a login code unless an unexpired one exists. Returns the new code,
   * formatted in groups of four, or undefined when one is already live.
   */
  mint: () => string | undefined;
  /** Spend the live code on a match, ending any existing session. */
  login: (presented: string) => Login;
  /** The live session a cookie names; refreshes its idle timer. */
  session: (id: string | undefined) => Session | undefined;
  /** End the session a cookie names, if any. */
  logout: (id: string | undefined) => void;
};

export function gate(entropy: Entropy = SYSTEM): Gate {
  let code: { value: string; expires: number } | undefined;
  let current: Session | undefined;
  const attempts: number[] = [];

  function liveCode() {
    if (code && code.expires <= entropy.now()) code = undefined;
    return code;
  }

  function mint(): string | undefined {
    if (liveCode()) return undefined;
    const value = base32(entropy.random(16));
    code = { value, expires: entropy.now() + CODE_TTL_MS };
    return value.match(/.{1,4}/g)?.join('-');
  }

  function login(presented: string): Login {
    const now = entropy.now();
    while (attempts.length > 0 && (attempts[0] as number) <= now - 60_000) attempts.shift();
    if (attempts.length >= ATTEMPTS_PER_MINUTE) {
      const retryAfterMs = (attempts[0] as number) + 60_000 - now;
      return { kind: 'limited', retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
    }
    attempts.push(now);
    const live = liveCode();
    if (!live || !sameSecret(normalizeCode(presented), live.value)) return { kind: 'wrong' };
    code = undefined;
    const replaced = current !== undefined;
    const id = entropy.random(32).toString('base64url');
    const csrf = entropy.random(32).toString('base64url');
    current = { key: digest(id), csrf, started: now, lastSeen: now };
    return { kind: 'ok', id, csrf, replaced };
  }

  function session(id: string | undefined): Session | undefined {
    if (id === undefined || current === undefined) return undefined;
    const now = entropy.now();
    if (now - current.lastSeen > SESSION_IDLE_MS || now - current.started > SESSION_MAX_MS) {
      current = undefined;
      return undefined;
    }
    if (!sameSecret(digest(id), current.key)) return undefined;
    current.lastSeen = now;
    return { ...current };
  }

  function logout(id: string | undefined): void {
    if (session(id)) current = undefined;
  }

  return { mint, login, session, logout };
}
