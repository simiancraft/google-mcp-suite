import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { SCOPES, tokenPath } from '../../auth/config.js';
import type { TokenStatus } from '../../auth/status.js';
import { fakeCredentials } from '../../lib/testing/fake-credentials.js';
import { htmlEscape, layout, loginPage, messagePage, statusPage } from './pages.js';

let restore: () => void;
beforeAll(() => {
  restore = fakeCredentials('work');
});
afterAll(() => restore());

describe('htmlEscape', () => {
  it('escapes the five characters that matter in text and quoted attributes', () => {
    expect(htmlEscape(`<a href="x" title='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
  });
});

describe('pages', () => {
  it('lays out a document that loads only the same-origin stylesheet', () => {
    const page = layout('T<i>', '<p>body</p>');
    expect(page).toContain('<title>T&lt;i&gt; · google-mcp-host setup</title>');
    expect(page).toContain('<link rel="stylesheet" href="/style.css">');
    expect(page).not.toContain('<script');
  });

  it('renders the login form, with an escaped notice when given', () => {
    expect(loginPage()).toContain('<form method="post" action="/login">');
    expect(loginPage()).not.toContain('class="notice');
    expect(loginPage({ text: 'bad <code>', error: true })).toContain(
      '<p class="notice error">bad &lt;code&gt;</p>',
    );
    expect(messagePage('Done', { text: 'ok' })).toContain('<p class="notice">ok</p>');
  });

  const status = (accounts: TokenStatus[], extra = {}) =>
    statusPage({ csrf: 'csrf"token', client: undefined, accounts, ...extra });

  it('shows the client without its secret, or why it is missing or unreadable', () => {
    expect(status([])).toContain('No OAuth client is installed yet.');
    expect(status([])).toContain('<button type="submit">Install client</button>');
    expect(status([], { clientError: 'Invalid <file>' })).toContain(
      '<p class="notice error">Invalid &lt;file&gt;</p>',
    );
    const web = status([], { client: { kind: 'web', clientId: 'id<1>', projectId: 'p&q' } });
    expect(web).toContain('Web application (web)');
    expect(web).toContain('<code>id&lt;1&gt;</code>');
    expect(web).toContain('<code>p&amp;q</code>');
    const installed = status([], { client: { kind: 'installed', clientId: 'id' } });
    expect(installed).toContain('Desktop app (installed)');
    expect(installed).toContain('not recorded');
    expect(installed).toContain('<summary>Rotate the client secret</summary>');
    expect(installed).toContain('<button type="submit">Rotate secret</button>');
  });

  it('lists accounts with their pin, token state, and missing scopes', () => {
    expect(status([])).toContain('No accounts yet.');
    writeFileSync(tokenPath('full'), JSON.stringify({ scope: SCOPES.join(' ') }));
    writeFileSync(tokenPath('partial'), JSON.stringify({ scope: SCOPES[0] }));
    const page = status(
      [
        {
          account: { label: 'work', email: 'me@example.com' },
          state: 'due-soon',
          remainingMs: 3_600_000,
        },
        { account: { label: 'full' }, state: 'fresh', remainingMs: 3 * 86_400_000 },
        { account: { label: 'partial' }, state: 'expired', remainingMs: -1 },
        { account: { label: 'gone<' }, state: 'missing' },
      ],
      { notice: { text: 'Saved' } },
    );
    expect(page).toContain('<p class="notice">Saved</p>');
    expect(page).toContain('me@example.com');
    expect(page).toContain('not pinned');
    expect(page).toContain('<td class="state-due-soon">due-soon</td>');
    expect(page).toContain('<td>1h</td>');
    expect(page).toContain('<td>3d 0h</td>');
    expect(page).toContain('<code>gone&lt;</code>');
    // 'work' has a token with no scope field, so every scope is missing.
    expect(page).toContain(`<td>${SCOPES.length}</td>`);
    expect(page).toContain('<td>none</td>');
    expect(page).toContain(`<td>${SCOPES.length - 1}</td>`);
    expect(page).toContain('<td>-</td>');
    expect(page).toContain('name="csrf" value="csrf&quot;token"');
    expect(path.basename(tokenPath('work'))).toBe('work.json');
  });
});
