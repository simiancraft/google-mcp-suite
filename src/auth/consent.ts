/**
 * One account's OAuth consent, from the authorization URL to the saved token,
 * shared by every surface that runs one (the doctor's loopback callback, the
 * host's setup page). The surface owns how the redirect reaches it; this
 * module owns the consent lock, the authorization parameters, state, PKCE,
 * the timeout, the code exchange, the token write, and the roster entry.
 */
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { CodeChallengeMethod } from 'google-auth-library';
import { writeJsonFile } from '../lib/utils/json.js';
import { saveAccount } from './accounts.js';
import { type ClientSecret, loadClientSecret, oauthClient } from './client.js';
import { loadConfig, resolveAccount, SCOPES, tokenPath } from './config.js';
import { acquireAuthLock } from './lock.js';

export const AUTH_TIMEOUT_MS = 5 * 60 * 1000;

/** What `complete` did: saved the token, found another completion running or finished, or outlived the consent. */
export type Completion = 'saved' | 'busy' | 'expired';

export type Consent = {
  account: string;
  /** The Google authorization URL the person opens. */
  authUrl: string;
  /** The random `state` Google echoes back to the redirect. */
  state: string;
  redirectUri: string;
  /** True until a completion starts or the consent ends. */
  accepting: () => boolean;
  /**
   * Exchange `code` with this consent's PKCE verifier and save the token. Only
   * the first call exchanges: a later call, or one after the consent ended,
   * resolves `busy`; an exchange that outlives the consent (timeout or cancel)
   * saves nothing and resolves `expired`. A failed exchange, or a response
   * without a refresh token, rejects and ends the consent with that error,
   * leaving any previous token in place.
   */
  complete: (code: string) => Promise<Completion>;
  /** End the consent without saving; `done` rejects with `reason`. A no-op once it has ended. */
  cancel: (reason?: Error) => void;
  /** Settles when the consent ends: resolves on a saved token, rejects otherwise. */
  done: Promise<void>;
};

export type ConsentOptions = {
  account: string;
  /**
   * Produces the redirect URI, called after the lock is taken so a surface
   * can bind its callback listener there (the doctor) or return a fixed URI
   * (the setup page). A rejection releases the lock.
   */
  redirect: () => Promise<string>;
  /** Prefills Google's account chooser; defaults to the account when it is an email. */
  loginHint?: string;
  timeoutMs?: number;
  /** The client secret, when the caller already read it. */
  secret?: ClientSecret;
};

/**
 * Take the consent lock and start a consent for `account`: offline access,
 * the consent prompt (so Google always returns a refresh token), the full
 * `SCOPES` union, a random `state`, and PKCE S256. The consent ends on
 * completion, cancel, an exchange failure, or after `timeoutMs`; the lock is
 * released when it ends.
 */
export async function startConsent(options: ConsentOptions): Promise<Consent> {
  const timeoutMs = options.timeoutMs ?? AUTH_TIMEOUT_MS;
  const config = loadConfig();
  const account = resolveAccount(options.account, config);
  const secret = options.secret ?? loadClientSecret();
  const release = acquireAuthLock(config.tokensDir, timeoutMs);
  let redirectUri: string;
  let client: ReturnType<typeof oauthClient>;
  let codeVerifier: string;
  let codeChallenge: string | undefined;
  try {
    redirectUri = await options.redirect();
    client = oauthClient(secret, redirectUri);
    ({ codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync());
    if (!codeChallenge) {
      throw new Error('PKCE challenge generation failed; cannot start the consent flow.');
    }
  } catch (error) {
    release();
    throw error;
  }
  const state = randomBytes(16).toString('hex');
  const loginHint = options.loginHint ?? (account.includes('@') ? account : undefined);
  const authUrl = client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: SCOPES,
    state,
    code_challenge_method: CodeChallengeMethod.S256,
    code_challenge: codeChallenge,
    ...(loginHint ? { login_hint: loginHint } : {}),
  });

  let settled = false;
  let exchanging = false;
  let resolveDone!: () => void;
  let rejectDone!: (error: unknown) => void;
  const done = new Promise<void>((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });
  // A surface that cancels need not await `done`; mark it handled so the
  // rejection is never reported as unhandled. Awaiting it still rejects.
  done.catch(() => {});
  const timer = setTimeout(() => {
    settle(new Error(`Authorization timed out after ${timeoutMs}ms; start it again.`));
  }, timeoutMs);
  function settle(error?: unknown): void {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    release();
    if (error === undefined) resolveDone();
    else rejectDone(error);
  }

  async function complete(code: string): Promise<Completion> {
    if (settled || exchanging) return 'busy';
    exchanging = true;
    try {
      const { tokens } = await client.getToken({ code, codeVerifier });
      // The consent may have ended while the exchange ran; it released the
      // lock then, so another consent may own the token file now.
      if (settled) return 'expired';
      // Offline access with the consent prompt always yields a refresh token;
      // without one the saved file would stop working within the hour, and
      // writing it would replace a token that still works.
      if (!tokens.refresh_token) {
        throw new Error(
          `Google returned no refresh token for ${account}; nothing was saved. Authorize it again.`,
        );
      }
      mkdirSync(config.tokensDir, { recursive: true, mode: 0o700 });
      // mkdir's mode applies only on create; tighten a pre-existing dir so
      // token filenames (account labels) stay unreadable to other users.
      chmodSync(config.tokensDir, 0o700);
      // Replace atomically: a crash mid-write leaves the previous token,
      // and the new file is 0600 from its first byte.
      writeJsonFile(tokenPath(account, config), tokens);
      // List the account where the doctor and the host read the roster; a
      // GOOGLE_MCP_TOKEN file lives outside tokens/, so it is no roster entry.
      if (config.tokenOverride === undefined) {
        saveAccount(
          loginHint === undefined ? { label: account } : { label: account, email: loginHint },
        );
      }
      settle();
      return 'saved';
    } catch (error) {
      settle(error);
      throw error;
    }
  }

  return {
    account,
    authUrl,
    state,
    redirectUri,
    accepting: () => !settled && !exchanging,
    complete,
    cancel: (reason = new Error('Authorization cancelled.')) => settle(reason),
    done,
  };
}
