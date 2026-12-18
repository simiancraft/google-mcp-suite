/**
 * Account roster: the doctor drives the OAuth flow across it, and the shared
 * HTTP host (src/host) serves every account on it.
 *
 * The roster lives outside the repo at `<GOOGLE_MCP_DIR>/accounts.json`, so real
 * email addresses never land in version control. Shape:
 *
 *   [
 *     { "label": "personal",    "email": "you@gmail.com" },
 *     { "label": "simiancraft", "email": "you@your-domain.com" }
 *   ]
 *
 * `label` is the GOOGLE_MCP_ACCOUNT value and the token filename
 * (`tokens/<label>.json`); `email` is optional and used as the consent
 * `login_hint` so the right Google account is preselected.
 *
 * The roster is optional. Single-account auth works with no file at all (the
 * email is its own label); the roster only powers `--all`, status, and prefill.
 * When absent, it is inferred from the token files already in `tokens/`.
 * Every consent records its account through `saveAccount`, so a label
 * authorized after the file exists is listed in it.
 */
import { existsSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { loadConfig, resolveAccount, tokenPath } from '../auth/config.js';
import { readJsonFile, writeJsonFile } from '../lib/utils/json.js';
import { acquireAuthLock } from './lock.js';

const AccountsFile = z.array(z.object({ label: z.string(), email: z.string().optional() }));

export type Account = z.infer<typeof AccountsFile>[number];

export function accountsFile(): string {
  return path.join(loadConfig().dir, 'accounts.json');
}

export function loadAccounts(): Account[] {
  try {
    return readJsonFile(accountsFile(), AccountsFile);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return inferFromTokens();
    if (err instanceof z.ZodError) {
      throw new Error('accounts.json must be an array of { label, email? }.');
    }
    throw err;
  }
}

/**
 * Turn a CLI argument into an account, even with no roster: a bare email is its
 * own label and its own login hint, so `doctor auth you@gmail.com` works from a
 * cold start. A known label resolves to its roster entry (with email prefill).
 */
export function toAccount(arg: string, roster: Account[]): Account {
  const known = roster.find((a) => a.label === arg || a.email === arg);
  if (known) return known;
  return arg.includes('@') ? { label: arg, email: arg } : { label: arg };
}

/**
 * Record an authorized account in the roster, upserting by label; an entry
 * without an email keeps the one already listed. The file is written only
 * when it exists, or when the account is an alias with a login hint (a bare
 * email label needs no roster). A new file is seeded from the token files on
 * disk, so creating it never drops an account the inferred roster listed.
 */
export function saveAccount(account: Account): void {
  const file = accountsFile();
  const alias = account.email !== undefined && account.email !== account.label;
  if (!existsSync(file) && !alias) return;
  const roster = loadAccounts();
  const index = roster.findIndex((entry) => entry.label === account.label);
  const previous = roster[index];
  const email = account.email ?? previous?.email;
  const entry: Account =
    email === undefined ? { label: account.label } : { label: account.label, email };
  if (previous !== undefined && previous.email === entry.email && existsSync(file)) return;
  if (index === -1) roster.push(entry);
  else roster[index] = entry;
  writeJsonFile(file, roster);
}

/** What `removeAccount` found: a token file to delete, and a roster entry to drop. */
export type Removed = { token: boolean; listed: boolean };

/**
 * Forget `label` on this machine: delete its token file and drop its roster
 * entry, under the consent lock so no consent writes the token meanwhile.
 * The grant at Google is untouched (that is `revokeToken`). Refused while
 * GOOGLE_MCP_TOKEN is set, since that one file serves every account.
 */
export function removeAccount(label: string): Removed {
  const config = loadConfig();
  if (config.tokenOverride !== undefined) {
    throw new Error('GOOGLE_MCP_TOKEN names one token file for every account; unset it first.');
  }
  const account = resolveAccount(label, config);
  const release = acquireAuthLock(config.tokensDir, 60_000);
  try {
    const file = tokenPath(account, config);
    const token = existsSync(file);
    rmSync(file, { force: true });
    const rosterFile = accountsFile();
    let listed = false;
    if (existsSync(rosterFile)) {
      const roster = loadAccounts();
      const kept = roster.filter((entry) => entry.label !== account);
      listed = kept.length !== roster.length;
      if (listed) writeJsonFile(rosterFile, kept);
    }
    return { token, listed };
  } finally {
    release();
  }
}

function inferFromTokens(): Account[] {
  try {
    return readdirSync(loadConfig().tokensDir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => ({ label: f.replace(/\.json$/, '') }));
  } catch {
    return [];
  }
}
