/**
 * Authorizing an account from the setup page. The consent itself (lock,
 * state, PKCE, exchange, identity check, token, and roster) is
 * `startConsent` in `src/auth`, shared with the doctor; this module holds the
 * one pending consent, picks its redirect URI, and turns each step into a
 * reply.
 *
 * Google's redirect lands on `GET /oauth2callback`, which is inert: it only
 * renders a confirm form, because a `SameSite=Strict` cookie is not sent on a
 * navigation Google started. The confirm `POST /consent/complete` comes from
 * this origin with the session cookie, and its `state` is the anti-forgery
 * token: it is random, and only the session that started the consent and
 * Google's redirect know it. The slot is cleared before the code exchange, so
 * a replay finds nothing.
 */
import { type ClientSecret, loadClientSecret } from '../../auth/client.js';
import { isValidAccount } from '../../auth/config.js';
import { type Consent, startConsent } from '../../auth/consent.js';
import { errorMessage } from '../../lib/utils/error.js';
import { sameSecret } from '../../lib/utils/secret.js';
import type { Authority } from './guard.js';
import { callbackPage, consentPage, elsewherePage, messagePage } from './pages.js';
import type { Session } from './session.js';

/** Longer than the doctor's 5 minutes: paste mode crosses machines. */
export const CONSENT_TIMEOUT_MS = 10 * 60_000;
export const CALLBACK_PATH = '/oauth2callback';

/** A page to send: its status and HTML. */
export type Reply = { status: number; body: string; location?: string };

/** Where Google sends the browser back, and whether the person pastes that address by hand. */
export type Redirect = { uri: string; paste: boolean };

/**
 * The redirect URI for a client `kind` reached at `authority`. On a loopback
 * origin, both kinds return to this page (a `web` client must register that
 * exact URI). Behind HTTPS, a `web` client returns to the setup origin; an
 * `installed` (Desktop) client accepts only loopback redirects, so it is sent
 * to a loopback address and the person pastes where the browser landed.
 */
export function redirectFor(
  kind: ClientSecret['kind'],
  authority: Authority,
  setupPort: number,
): Redirect {
  if (!authority.secure || kind === 'web') {
    return { uri: `${authority.origin}${CALLBACK_PATH}`, paste: false };
  }
  return { uri: `http://127.0.0.1:${setupPort}${CALLBACK_PATH}`, paste: true };
}

/** Google's documented redirect errors, mapped to text; anything else is not echoed. */
const GOOGLE_ERRORS: Readonly<Record<string, string>> = {
  access_denied: "Consent was declined on Google's screen.",
  admin_policy_enforced: "A Google Workspace administrator's policy blocks this client or a scope.",
  disallowed_useragent: 'Google does not allow sign-in from this browser.',
  org_internal: 'The OAuth client is limited to users in its own Google Workspace organization.',
  invalid_client: 'Google did not accept the OAuth client.',
  invalid_request: 'Google rejected the authorization request.',
  invalid_scope: 'Google rejected one of the requested scopes.',
  unauthorized_client: 'The OAuth client may not use this kind of authorization.',
  server_error: 'Google had a server error; start again.',
  temporarily_unavailable: 'Google is temporarily unavailable; start again.',
};

export function googleError(code: string): string {
  return Object.hasOwn(GOOGLE_ERRORS, code)
    ? (GOOGLE_ERRORS[code] as string)
    : 'Google returned an error this page does not recognize.';
}

type Pending = {
  consent: Consent;
  sessionKey: string;
  redirect: Redirect;
  kind: ClientSecret['kind'];
};

export type Consents = {
  /** The account whose consent `session` started and that is still waiting. */
  waitingFor: (session: Session) => string | undefined;
  /** `POST /consent`: start one, from the form's `label` and optional `email`. */
  start: (form: URLSearchParams, session: Session, authority: Authority) => Promise<Reply>;
  /** `GET /consent`: the page for the session's waiting consent. */
  view: (session: Session) => Reply;
  /** `GET /oauth2callback`: the inert confirm form. */
  callback: (query: URLSearchParams) => Reply;
  /** `POST /consent/complete`: finish from the confirm form or a pasted address. */
  complete: (
    form: URLSearchParams,
    session: Session | undefined,
    authority: Authority,
  ) => Promise<Reply>;
  /** End the waiting consent, if any; the lock is released. */
  cancel: (reason: string) => void;
};

const back = (status: number, title: string, text: string): Reply => ({
  status,
  body: messagePage(title, { text, error: true }),
});

/** The callback fields from the confirm form, or from a pasted redirect address. */
function callbackFields(form: URLSearchParams): URLSearchParams | undefined {
  const pasted = form.get('url');
  if (pasted === null) return form;
  try {
    return new URL(pasted.trim()).searchParams;
  } catch {
    return undefined;
  }
}

function only(fields: URLSearchParams, names: readonly string[]): URLSearchParams {
  const kept = new URLSearchParams();
  for (const name of names) {
    const value = fields.get(name);
    if (value !== null) kept.set(name, value);
  }
  return kept;
}

const CALLBACK_FIELDS = ['state', 'code', 'error'] as const;

export type ConsentsOptions = {
  /** The setup listener's port, for the paste-mode loopback redirect. */
  port: () => number;
  log: (line: string) => void;
  /**
   * Close an account's live MCP sessions; returns how many (the host's
   * `closeAccount`). Called once a consent saves a token.
   */
  closeSessions: (label: string) => number;
  timeoutMs?: number;
};

export function consents(options: ConsentsOptions): Consents {
  let pending: Pending | undefined;

  const live = () => (pending?.consent.accepting() ? pending : undefined);

  function view(session: Session): Reply {
    const waiting = live();
    if (!waiting || waiting.sessionKey !== session.key) {
      return { status: 303, body: '', location: '/' };
    }
    return {
      status: 200,
      body: consentPage({
        account: waiting.consent.account,
        authUrl: waiting.consent.authUrl,
        redirectUri: waiting.redirect.uri,
        paste: waiting.redirect.paste,
        web: waiting.kind === 'web',
        csrf: session.csrf,
      }),
    };
  }

  async function start(
    form: URLSearchParams,
    session: Session,
    authority: Authority,
  ): Promise<Reply> {
    const label = (form.get('label') ?? '').trim();
    const email = (form.get('email') ?? '').trim();
    if (!isValidAccount(label)) {
      return back(400, 'Not started', 'A label uses only letters, digits, and . _ % + @ -.');
    }
    if (email !== '' && !/^[^\s@]+@[^\s@]+$/.test(email)) {
      return back(400, 'Not started', `${email} is not an email address.`);
    }
    if (live()) {
      return back(
        409,
        'Not started',
        `An authorization for ${pending?.consent.account} is already waiting; finish or cancel it first.`,
      );
    }
    let secret: ClientSecret;
    try {
      secret = loadClientSecret();
    } catch (error) {
      return back(409, 'Not started', `Install an OAuth client first (${errorMessage(error)}).`);
    }
    const redirect = redirectFor(secret.kind, authority, options.port());
    let consent: Consent;
    try {
      consent = await startConsent({
        account: label,
        redirect: async () => redirect.uri,
        timeoutMs: options.timeoutMs ?? CONSENT_TIMEOUT_MS,
        secret,
        ...(email ? { loginHint: email } : {}),
      });
    } catch (error) {
      return back(409, 'Not started', errorMessage(error));
    }
    const entry: Pending = { consent, sessionKey: session.key, redirect, kind: secret.kind };
    pending = entry;
    options.log(`google-mcp-host setup: authorizing ${consent.account} (redirect ${redirect.uri})`);
    consent.done.then(
      () => {
        if (pending === entry) pending = undefined;
        options.log(`google-mcp-host setup: authorized ${consent.account}`);
      },
      (error: unknown) => {
        if (pending === entry) pending = undefined;
        options.log(
          `google-mcp-host setup: authorization of ${consent.account} ended: ${errorMessage(error)}`,
        );
      },
    );
    return { status: 303, body: '', location: '/consent' };
  }

  function callback(query: URLSearchParams): Reply {
    return { status: 200, body: callbackPage(only(query, CALLBACK_FIELDS)) };
  }

  async function complete(
    form: URLSearchParams,
    session: Session | undefined,
    authority: Authority,
  ): Promise<Reply> {
    const fields = callbackFields(form);
    if (!fields) {
      return back(400, 'Not finished', 'Paste the whole address the browser landed on.');
    }
    if (!session) {
      // Another browser or profile: hand the address back for the setup tab.
      const address = `${authority.origin}${CALLBACK_PATH}?${only(fields, CALLBACK_FIELDS)}`;
      return { status: 401, body: elsewherePage(address) };
    }
    const waiting = live();
    if (!waiting) {
      return back(410, 'Not finished', 'No authorization is waiting; start it again.');
    }
    if (waiting.sessionKey !== session.key) {
      return back(403, 'Not finished', 'This authorization was started in another session.');
    }
    if (!sameSecret(fields.get('state') ?? '', waiting.consent.state)) {
      return back(403, 'Not finished', 'This answer is not for the authorization that is waiting.');
    }
    const error = fields.get('error');
    if (error !== null) {
      waiting.consent.cancel(new Error(googleError(error)));
      return back(400, 'Not authorized', googleError(error));
    }
    const code = fields.get('code');
    if (!code) {
      return back(400, 'Not finished', 'The address carries no authorization code.');
    }
    pending = undefined;
    try {
      const result = await waiting.consent.complete(code);
      if (result !== 'saved') {
        return back(410, 'Not finished', 'The authorization expired; start it again.');
      }
    } catch (failure) {
      return back(400, 'Not authorized', errorMessage(failure));
    }
    // A live session keeps the client it opened with until it ends: the
    // replaced token's grant, and for a label that was not pinned, perhaps
    // another mailbox. Closing it makes its client initialize again on the
    // token now on disk.
    const { account } = waiting.consent;
    const closed = options.closeSessions(account);
    return {
      status: 200,
      body: messagePage('Authorized', {
        text: `${account} is authorized; ${closed} session${closed === 1 ? '' : 's'} on the previous token closed; the host serves it on its next session.`,
      }),
    };
  }

  function cancel(reason: string): void {
    pending?.consent.cancel(new Error(reason));
    pending = undefined;
  }

  return {
    waitingFor: (session) => {
      const waiting = live();
      return waiting?.sessionKey === session.key ? waiting.consent.account : undefined;
    },
    start,
    view,
    callback,
    complete,
    cancel,
  };
}
