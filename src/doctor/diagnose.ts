/**
 * The doctor's diagnostic: a state-aware, version-accurate health check that an
 * agent (or human) reads to know what to do next. Three subjects, then a single
 * next action: provisioning, accounts, services.
 */
import { existsSync } from 'node:fs';
import { type Account, loadAccounts } from '../auth/accounts.js';
import { loadConfig, SCOPES } from '../auth/config.js';
import { isInvalidGrant } from '../auth/oauth.js';
import { grantedScopes, humanizeRemaining, statusFor } from '../auth/status.js';
import { errorMessage } from '../lib/utils/error.js';
import { AGENT_AUTH_NOTE } from './auth.js';
import { requiredApis, SERVICES, type ServiceInfo, scopeRegistryDrift } from './services.js';
import { ICON } from './status.js';

export type DiagnoseOptions = { probe?: boolean; services?: ServiceInfo[]; now?: number };

/** `doctor scopes`: the provisioning quick reference, version-accurate. */
export function renderScopes(): void {
  console.log('Enable these Google Cloud APIs:');
  for (const a of requiredApis()) console.log(`  ${a}`);
  console.log('\nDeclare these OAuth scopes on the consent screen:');
  for (const s of SCOPES) console.log(`  ${s}`);
}

export async function diagnose(options: DiagnoseOptions = {}): Promise<void> {
  const probe = options.probe ?? true;
  const services = options.services ?? SERVICES;
  const now = options.now ?? Date.now();
  console.log('google-mcp doctor\n');

  // 1. Provisioning
  console.log('Provisioning');
  const secret = loadConfig().clientSecretPath;
  const hasSecret = existsSync(secret);
  console.log(`  [${hasSecret ? '✓' : '✗'}] OAuth client secret  ${secret}`);
  if (!hasSecret) {
    console.log('       → Create an OAuth Desktop client in Google Cloud and save it here.');
    console.log(`       → Enable APIs: ${requiredApis().join(', ')}`);
    console.log(
      '       → Declare these scopes on the consent screen, add yourself as a test user:',
    );
    for (const s of SCOPES) console.log(`           ${s}`);
    console.log('       → Full walkthrough: PROVISIONING.md');
  }
  const drift = scopeRegistryDrift(
    [...SCOPES],
    services.flatMap((s) => s.scopes),
  );
  const driftClean = drift.missing.length === 0 && drift.extra.length === 0;
  console.log(
    `  [${driftClean ? '✓' : '✗'}] Scope registry  ${SCOPES.length} scopes across ${services.length} services`,
  );
  if (drift.missing.length)
    console.log(`       unattributed in services.ts: ${drift.missing.join(', ')}`);
  if (drift.extra.length) console.log(`       not in auth SCOPES: ${drift.extra.join(', ')}`);

  // 2. Accounts
  const accounts = loadAccounts();
  console.log(`\nAccounts (${accounts.length})`);
  if (accounts.length === 0) {
    console.log('  none yet; authorize one: google-mcp-doctor auth you@example.com');
  }
  const statuses = accounts.map((acct) => statusFor(acct, now));
  const authorized = statuses.filter((s) => s.state !== 'missing').map((s) => s.account);
  // Collect service results first so each account line reflects any rejected grant.
  const rejected = new Set<string>();
  const serviceLines: string[] = [];
  for (const svc of services) {
    if (!svc.implemented) {
      serviceLines.push(`  · ${svc.name}  planned`);
      continue;
    }
    if (!probe || authorized.length === 0 || !svc.probe) {
      serviceLines.push(
        `  ${svc.name}  implemented${probe && authorized.length === 0 ? ' (no account to probe)' : ''}`,
      );
      continue;
    }
    for (const acct of authorized) {
      try {
        const who = await svc.probe(acct.label);
        serviceLines.push(`  ✓ ${svc.name}  ${acct.label} → ${who}`);
      } catch (err) {
        if (isInvalidGrant(err)) rejected.add(acct.label);
        serviceLines.push(`  ✗ ${svc.name}  ${acct.label} → ${errorMessage(err)}`);
      }
    }
  }

  const needsScopes: Account[] = [];
  for (const st of statuses) {
    const acct = st.account;
    if (st.state === 'missing') {
      console.log(
        `  ${ICON.missing} ${acct.label}  no token; run: google-mcp-doctor auth ${acct.label}`,
      );
      continue;
    }
    const granted = new Set(grantedScopes(acct.label) ?? []);
    const missing = SCOPES.filter((s) => !granted.has(s));
    const note =
      missing.length === 0
        ? `${SCOPES.length}/${SCOPES.length} scopes`
        : `MISSING ${missing.length} scope(s)`;
    const invalid = rejected.has(acct.label);
    const expiry = invalid
      ? 'invalid_grant (re-auth required)'
      : st.remainingMs === undefined
        ? 'no fixed expiry'
        : st.state === 'expired'
          ? 'expired'
          : `${humanizeRemaining(st.remainingMs)} left`;
    console.log(`  ${invalid ? ICON.expired : ICON[st.state]} ${acct.label}  ${note}  ${expiry}`);
    for (const s of missing) console.log(`       missing: ${s}`);
    if (missing.length) {
      needsScopes.push(acct);
      console.log(`       → re-auth to pick them up: google-mcp-doctor auth ${acct.label}`);
    }
  }

  // 3. Services
  console.log('\nServices');
  for (const line of serviceLines) console.log(line);

  // 4. Next action
  console.log('');
  const due = statuses.filter((s) => s.state !== 'fresh' || rejected.has(s.account.label));
  if (!hasSecret) {
    console.log('Next: finish provisioning above, then re-run doctor.');
  } else if (accounts.length === 0) {
    console.log('Next: authorize an account → google-mcp-doctor auth you@example.com');
  } else if (due.length) {
    console.log(`Next: authorize ${due.length} account(s) → google-mcp-doctor auth`);
  } else if (needsScopes.length) {
    // A bare `auth` re-authorizes only due accounts, so name each one.
    for (const acct of needsScopes) {
      console.log(`Next: re-authorize for new scopes → google-mcp-doctor auth ${acct.label}`);
    }
  } else {
    console.log('All set: client secret present, accounts fresh, services reachable.');
  }
  if (hasSecret && (accounts.length === 0 || due.length > 0 || needsScopes.length > 0)) {
    console.log(AGENT_AUTH_NOTE);
  }
}
