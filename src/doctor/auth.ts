/**
 * Authorize accounts through the browser consent flow, one at a time.
 *
 *   google-mcp-doctor auth you@example.com   # one account, works with no roster
 *   google-mcp-doctor auth --all             # every account in the roster
 *   google-mcp-doctor auth                   # re-auth only what is expired/due
 */

import { parseArgs } from 'node:util';
import { type Account, loadAccounts, toAccount } from '../auth/accounts.js';
import { AUTH_TIMEOUT_MS } from '../auth/consent.js';
import { authorizedClient, isInvalidGrant, runAuthFlow } from '../auth/oauth.js';
import { statusFor } from '../auth/status.js';
import { openInBrowser } from './browser.js';

async function refreshToken(label: string): Promise<void> {
  const client = await authorizedClient(label);
  await client.refreshAccessToken();
}

export async function selectTargets(
  args: string[],
  roster: Account[] = loadAccounts(),
  now: number = Date.now(),
  refresh = refreshToken,
): Promise<Account[]> {
  const flags = new Set(args.filter((a) => a.startsWith('--')));
  const names = args.filter((a) => !a.startsWith('--'));
  if (names.length > 0) return names.map((n) => toAccount(n, roster));
  if (flags.has('--all')) {
    if (roster.length === 0) {
      throw new Error(
        'No accounts configured. Pass an email: google-mcp-doctor auth you@example.com',
      );
    }
    return roster;
  }
  const targets: Account[] = [];
  for (const account of roster) {
    if (statusFor(account, now).state !== 'fresh') {
      targets.push(account);
      continue;
    }
    try {
      await refresh(account.label);
    } catch (err) {
      // A transient failure does not establish that consent is needed.
      if (isInvalidGrant(err)) targets.push(account);
    }
  }
  return targets;
}

/**
 * The agent-facing note printed beside an auth next step (doctor's diagnostic
 * and its usage): who runs the command, what it does, and what the person does.
 */
export const AGENT_AUTH_NOTE =
  "If you are an AI agent, run the auth command yourself: it prints a consent URL, tries to open the person's browser, and waits for the callback, and the person only approves the consent screen (if no browser opens, give them the printed URL). Run auth commands one at a time, never in parallel; one command can authorize several accounts. Then rerun google-mcp-doctor.";

/**
 * Plain decimal digits only: `Number()` alone would also accept `0x10`, `1e3`,
 * and padded whitespace.
 */
function parsePort(raw: string): number {
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || port > 65535) {
    throw new Error(`--port must be an integer from 0 to 65535, got ${JSON.stringify(raw)}`);
  }
  return port;
}

export type RunAuthDeps = {
  authorize?: typeof runAuthFlow;
  openBrowser?: (url: string) => void;
};

export async function runAuth(args: string[], deps: RunAuthDeps = {}): Promise<void> {
  const authorize = deps.authorize ?? runAuthFlow;
  const openBrowser = deps.openBrowser ?? openInBrowser;
  const { values, positionals } = parseArgs({
    args,
    options: { all: { type: 'boolean' }, port: { type: 'string' } },
    strict: true,
    allowPositionals: true,
  });
  const port = values.port === undefined ? undefined : parsePort(values.port);
  const targets = await selectTargets([...positionals, ...(values.all ? ['--all'] : [])]);
  if (targets.length === 0) {
    console.log('Nothing due; all tokens are fresh. Pass an email/label, or --all to force.');
    return;
  }
  console.log(`Authorizing: ${targets.map((t) => t.label).join(', ')}\n`);
  for (const acct of targets) {
    const who = `${acct.label}${acct.email ? ` (${acct.email})` : ''}`;
    console.log(`→ ${who}`);
    await authorize(acct.label, {
      // The opener cannot report whether a browser appeared, so say only what
      // is known and point at the printed URL.
      openBrowser: (url) => {
        console.log(
          `Opening a browser for ${who}; if none appears, give the person the consent URL printed on stderr. Waiting for consent approval; this command times out after ${AUTH_TIMEOUT_MS / 1000} seconds.`,
        );
        openBrowser(url);
      },
      ...(port !== undefined ? { port } : {}),
      ...(acct.email ? { loginHint: acct.email } : {}),
    });
    console.log('  done.\n');
  }
  console.log('Done. Confirm with: google-mcp-doctor status');
}
