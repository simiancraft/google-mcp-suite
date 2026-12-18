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
  notice?: Notice;
};

function clientSection(status: Status): string {
  if (status.clientError) {
    return `<p class="notice error">${htmlEscape(status.clientError)}</p>`;
  }
  if (!status.client) {
    return '<p>No OAuth client is installed yet.</p>';
  }
  const { kind, clientId, projectId } = status.client;
  return `<table>
<tr><th>Type</th><td>${kind === 'installed' ? 'Desktop app (installed)' : 'Web application (web)'}</td></tr>
<tr><th>Client ID</th><td><code>${htmlEscape(clientId)}</code></td></tr>
<tr><th>Project</th><td>${projectId ? `<code>${htmlEscape(projectId)}</code>` : '<span class="note">not recorded</span>'}</td></tr>
</table>`;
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
</tr>`,
    )
    .join('\n');
  return `<table>
<tr><th>Label</th><th>Google account</th><th>Token</th><th>Remaining</th><th>Missing scopes</th></tr>
${rows}
</table>`;
}

/** The signed-in page: the OAuth client, then the accounts. */
export function statusPage(status: Status): string {
  return layout(
    'Status',
    `${notice(status.notice)}<h2>OAuth client</h2>
${clientSection(status)}
<h2>Accounts</h2>
${accountsSection(status)}
<form method="post" action="/logout">
<input type="hidden" name="csrf" value="${htmlEscape(status.csrf)}">
<button type="submit">Sign out</button>
</form>`,
  );
}
