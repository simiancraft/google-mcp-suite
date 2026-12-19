/**
 * Refresh-token countdown for every known account, shared by the doctor and
 * the host's setup page. Only a refresh token with a reported lifetime
 * (`refresh_token_expires_in`) has a countdown, measured from the token file's
 * modification time, which approximates when consent completed.
 */
import { statSync } from 'node:fs';
import { z } from 'zod';
import { readJsonFile } from '../lib/utils/json.js';
import { type Account, loadAccounts } from './accounts.js';
import { tokenPath } from './config.js';

// The two token-file fields the countdown reads; tolerant of every other key.
const TokenFile = z.object({
  refresh_token_expires_in: z.number().optional(),
  scope: z.string().optional(),
});

const DUE_SOON_MS = 48 * 60 * 60 * 1000;

export type TokenState = 'fresh' | 'due-soon' | 'expired' | 'missing';

export type TokenStatus = {
  account: Account;
  authorizedAt?: Date;
  expiresAt?: Date;
  remainingMs?: number;
  state: TokenState;
};

export function statusFor(account: Account, now: number): TokenStatus {
  const file = tokenPath(account.label);
  let authorizedAt: Date;
  let lifetime: number | undefined;
  try {
    authorizedAt = statSync(file).mtime;
    lifetime = readJsonFile(file, TokenFile).refresh_token_expires_in;
  } catch {
    return { account, state: 'missing' };
  }
  if (lifetime === undefined) return { account, authorizedAt, state: 'fresh' };
  const expiresAt = new Date(authorizedAt.getTime() + lifetime * 1000);
  const remainingMs = expiresAt.getTime() - now;
  const state: TokenState =
    remainingMs <= 0 ? 'expired' : remainingMs <= DUE_SOON_MS ? 'due-soon' : 'fresh';
  return { account, authorizedAt, expiresAt, remainingMs, state };
}

export function allStatuses(now: number): TokenStatus[] {
  return loadAccounts().map((a) => statusFor(a, now));
}

/** Scopes Google actually granted this account, or null if no token exists. */
export function grantedScopes(label: string): string[] | null {
  try {
    const raw = readJsonFile(tokenPath(label), TokenFile);
    return raw.scope ? raw.scope.split(' ').filter(Boolean) : [];
  } catch {
    return null;
  }
}

export function humanizeRemaining(ms: number | undefined): string {
  if (ms === undefined) return '-';
  if (ms <= 0) return 'expired';
  const hours = Math.floor(ms / 3_600_000);
  const days = Math.floor(hours / 24);
  return days >= 1 ? `${days}d ${hours % 24}h` : `${hours}h`;
}
