/**
 * The setup page's HTML and stylesheet, as string constants: plain `tsc`
 * copies no assets. The pages are server-rendered forms with no script, so
 * the Content-Security-Policy allows none; every interpolated value still
 * passes through `htmlEscape`.
 */
import type { ClientSummary } from '../../auth/client.js';
import { SCOPES } from '../../auth/config.js';
import { grantedScopes, humanizeRemaining, type TokenStatus } from '../../auth/status.js';

export const STYLE = `:root { color-scheme: light dark; font-family: system-ui, sans-serif; line-height: 1.5; }
body { max-width: 46rem; margin: 2rem auto; padding: 0 1rem; }
h1 { font-size: 1.5rem; margin-bottom: 0.25rem; }
h2 { font-size: 1.15rem; margin-top: 2rem; border-bottom: 1px solid #8884; padding-bottom: 0.25rem; }
table { border-collapse: collapse; width: 100%; }
th, td { text-align: left; padding: 0.35rem 0.5rem; border-bottom: 1px solid #8883; vertical-align: top; }
code, input[type=text], textarea { font-family: ui-monospace, monospace; }
input[type=text], textarea { width: 100%; box-sizing: border-box; padding: 0.4rem; }
label { display: block; margin: 0.75rem 0 0.25rem; }
button { margin-top: 0.75rem; padding: 0.4rem 0.9rem; cursor: pointer; }
form.inline { display: inline; }
.note { color: #777; font-size: 0.9rem; }
.notice { padding: 0.6rem 0.8rem; border-left: 4px solid #2a7; background: #2a71; }
.notice.error { border-color: #c33; background: #c331; }
.state-fresh { color: #2a7; } .state-due-soon { color: #c80; }
.state-expired, .state-missing { color: #c33; }
`;

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escape text for an HTML element or a quoted attribute. */
export function htmlEscape(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ESCAPES[c] as string);
}

/** A whole document: the shared head, a heading, and `body` (already HTML). */
export function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${htmlEscape(title)} · google-mcp-host setup</title>
<link rel="stylesheet" href="/style.css">
</head>
<body>
<h1>google-mcp-host setup</h1>
${body}
</body>
</html>
`;
}

/** A notice above a page's content: a confirmation, or an error when `error` is set. */
export type Notice = { text: string; error?: boolean };

function notice(value: Notice | undefined): string {
  if (!value) return '';
  return `<p class="notice${value.error ? ' error' : ''}">${htmlEscape(value.text)}</p>\n`;
}

/** The login form. The code is printed in the host's log, never on a page. */
export function loginPage(message?: Notice): string {
  return layout(
    'Sign in',
    `${notice(message)}<p>Enter the login code from the host's log. Read it with
<code>docker logs &lt;container&gt;</code>, <code>journalctl --user -u google-mcp-host</code>,
or the terminal running the host. A code works once and expires after 10 minutes; reloading
this page prints a new one only after the last is used or expires.</p>
<form method="post" action="/login">
<label for="code">Login code</label>
<input type="text" id="code" name="code" autocomplete="off" autofocus required>
<button type="submit">Sign in</button>
</form>`,
  );
}

/** A page with one message and a link back to the status page. */
export function messagePage(title: string, message: Notice): string {
  return layout(title, `${notice(message)}<p><a href="/">Back to setup</a></p>`);
}

/** What the status page shows; never a secret, a token, or anything derived from one. */
export type Status = {
  csrf: string;
  client: ClientSummary | undefined;
  /** Set when the client file exists but cannot be read or is invalid. */
  clientError?: string;
  accounts: TokenStatus[];
  /** The account whose consent this session started and that is still waiting. */
  waiting?: string;
  notice?: Notice;
};

/** The paste form for the client JSON: install into an empty install, or rotate the same client. */
function clientForm(status: Status): string {
  const rotating = status.client !== undefined;
  return `<form method="post" action="/client">
${csrfField(status.csrf)}
<label for="client">${rotating ? 'New secret for this client' : 'OAuth client JSON'}</label>
<textarea id="client" name="client" rows="6" required spellcheck="false"></textarea>
<p class="note">${
    rotating
      ? 'Paste the JSON downloaded after rotating this client&#39;s secret in the Cloud console. A different client is refused here, because every saved token was issued against this one; switch clients by replacing the file on disk.'
      : 'Paste the JSON the Cloud console downloads for a Desktop app (or web application) client; see PROVISIONING.md.'
  } The page stores it and never shows the secret again.</p>
<button type="submit">${rotating ? 'Rotate secret' : 'Install client'}</button>
</form>`;
}

function clientSection(status: Status): string {
  if (status.clientError) {
    return `<p class="notice error">${htmlEscape(status.clientError)}</p>`;
  }
  if (!status.client) {
    return `<p>No OAuth client is installed yet.</p>
${clientForm(status)}`;
  }
  const { kind, clientId, projectId } = status.client;
  return `<table>
<tr><th>Type</th><td>${kind === 'installed' ? 'Desktop app (installed)' : 'Web application (web)'}</td></tr>
<tr><th>Client ID</th><td><code>${htmlEscape(clientId)}</code></td></tr>
<tr><th>Project</th><td>${projectId ? `<code>${htmlEscape(projectId)}</code>` : '<span class="note">not recorded</span>'}</td></tr>
</table>
<details><summary>Rotate the client secret</summary>
${clientForm(status)}
</details>`;
}

function missingScopes(label: string): string {
  const granted = grantedScopes(label);
  if (granted === null) return '-';
  const missing = SCOPES.filter((scope) => !granted.includes(scope)).length;
  return missing === 0 ? 'none' : String(missing);
}

function accountsSection(status: Status): string {
  if (status.accounts.length === 0) {
    return '<p>No accounts yet.</p>';
  }
  const rows = status.accounts
    .map(
      ({ account, state, remainingMs }) => `<tr>
<td><code>${htmlEscape(account.label)}</code></td>
<td>${account.email ? htmlEscape(account.email) : '<span class="note">not pinned</span>'}</td>
<td class="state-${state}">${state}</td>
<td>${humanizeRemaining(remainingMs)}</td>
<td>${missingScopes(account.label)}</td>
<td><a href="/remove?${new URLSearchParams({ label: account.label })}">Remove</a></td>
</tr>`,
    )
    .join('\n');
  return `<table>
<tr><th>Label</th><th>Google account</th><th>Token</th><th>Remaining</th><th>Missing scopes</th><th></th></tr>
${rows}
</table>`;
}

function csrfField(csrf: string): string {
  return `<input type="hidden" name="csrf" value="${htmlEscape(csrf)}">`;
}

function authorizeSection(status: Status): string {
  if (status.waiting !== undefined) {
    return `<p>An authorization for <code>${htmlEscape(status.waiting)}</code> is waiting.
<a href="/consent">Continue it</a>.</p>`;
  }
  return `<form method="post" action="/consent">
${csrfField(status.csrf)}
<label for="label">Label</label>
<input type="text" id="label" name="label" required placeholder="work, or you@example.com">
<label for="email">Google account (optional)</label>
<input type="text" id="email" name="email" placeholder="you@example.com">
<p class="note">The label names the account in MCP URLs and token files. When it is not
itself an email address, give the Google account here: Google's chooser opens on it, and
consent from any other account is refused. Authorizing a label again replaces its token.</p>
<button type="submit">Authorize</button>
</form>`;
}

/** The signed-in page: the OAuth client, authorizing an account, then the accounts. */
export function statusPage(status: Status): string {
  return layout(
    'Status',
    `${notice(status.notice)}<h2>OAuth client</h2>
${clientSection(status)}
<h2>Authorize an account</h2>
${authorizeSection(status)}
<h2>Accounts</h2>
${accountsSection(status)}
<form method="post" action="/logout">
${csrfField(status.csrf)}
<button type="submit">Sign out</button>
</form>`,
  );
}

/** The waiting consent: the link to Google, where Google returns, and the paste form. */
export type ConsentView = {
  account: string;
  authUrl: string;
  redirectUri: string;
  paste: boolean;
  web: boolean;
  csrf: string;
};

export function consentPage(view: ConsentView): string {
  const returns = view.paste
    ? `<p>Google then sends the browser to <code>${htmlEscape(view.redirectUri)}</code>, where
nothing answers, so the page fails to load; that is expected. Copy the whole address from the
address bar and paste it below.</p>`
    : `<p>Google then sends the browser back to <code>${htmlEscape(view.redirectUri)}</code>;
confirm there to finish.${
        view.web ? ' A web client must list this exact redirect URI in the Cloud console.' : ''
      }</p>
<p class="note">If Google's redirect opened in another browser or profile, paste the address it
landed on below instead.</p>`;
  return layout(
    'Authorize',
    `<h2>Authorize <code>${htmlEscape(view.account)}</code></h2>
<p><a href="${htmlEscape(view.authUrl)}" rel="noreferrer">Continue to Google</a> and give consent as
the account this label is for. The authorization expires after 10 minutes.</p>
${returns}
<form method="post" action="/consent/complete">
<label for="url">Address the browser landed on</label>
<input type="text" id="url" name="url" autocomplete="off" required>
<button type="submit">Finish authorizing</button>
</form>
<form method="post" action="/consent/cancel">
${csrfField(view.csrf)}
<button type="submit">Cancel</button>
</form>`,
  );
}

/** Where Google's redirect lands: an inert form that carries the answer back by POST. */
export function callbackPage(fields: URLSearchParams): string {
  const hidden = [...fields]
    .map(
      ([name, value]) =>
        `<input type="hidden" name="${htmlEscape(name)}" value="${htmlEscape(value)}">`,
    )
    .join('\n');
  return layout(
    'Finish authorizing',
    `<h2>Finish authorizing</h2>
<p>Google sent this browser back with its answer. Confirm to finish in the setup session that
started the authorization.</p>
<form method="post" action="/consent/complete">
${hidden}
<button type="submit">Finish authorizing</button>
</form>`,
  );
}

/** A confirm from a browser that is not signed in: the address to paste into the setup tab. */
export function elsewherePage(address: string): string {
  return layout(
    'Finish in the setup tab',
    `<p class="notice error">This browser is not signed in to setup.</p>
<p>If the authorization was started in another browser or profile, copy this address and paste
it into the setup tab there.</p>
<input type="text" readonly value="${htmlEscape(address)}" aria-label="Redirect address">`,
  );
}

/** The two ways to remove an account, each its own form, with what each one does. */
export function removePage(label: string, csrf: string): string {
  const fields = `${csrfField(csrf)}
<input type="hidden" name="label" value="${htmlEscape(label)}">`;
  return layout(
    'Remove',
    `<h2>Remove <code>${htmlEscape(label)}</code></h2>
<p><strong>Forget here</strong> deletes this account's token file and roster entry and closes
its live MCP sessions. The grant at Google stays: the Google account still lists this app
under third-party access, and any copy of the token (a backup or a snapshot) still works.</p>
<form method="post" action="/remove">
${fields}
<button type="submit">Forget here</button>
</form>
<p><strong>Revoke at Google and forget</strong> first asks Google to revoke the grant, then
forgets as above. Revocation removes every scope this Google account granted to the Cloud
project, for every OAuth client in that project: every machine or install that shares the
project loses this account until it is authorized again. If Google does not confirm the
revocation, nothing is removed, so it can be tried again.</p>
<form method="post" action="/remove">
${fields}
<input type="hidden" name="revoke" value="yes">
<button type="submit">Revoke at Google and forget</button>
</form>
<p><a href="/">Back to setup</a></p>`,
  );
}
