/**
 * `doctor status`: the refresh-token countdown (src/auth/status.ts) as a table.
 */
import { allStatuses, humanizeRemaining, type TokenState } from '../auth/status.js';

export const ICON: Record<TokenState, string> = {
  fresh: '✓',
  'due-soon': '⚠',
  expired: '✗',
  missing: '·',
};

function stamp(d: Date | undefined): string {
  return d ? d.toISOString().slice(0, 16).replace('T', ' ') : '-';
}

/** `doctor status`: the at-a-glance countdown table. */
export function renderStatus(): void {
  const statuses = allStatuses(Date.now());
  if (statuses.length === 0) {
    console.log('No accounts found. Authorize one: google-mcp-doctor auth you@example.com');
    return;
  }
  console.table(
    statuses.map((s) => ({
      account: s.account.label,
      authorized: stamp(s.authorizedAt),
      expires: stamp(s.expiresAt),
      'time left': humanizeRemaining(s.remainingMs),
      state: `${ICON[s.state]} ${s.state}`,
    })),
  );
  const due = statuses.filter((s) => s.state !== 'fresh');
  if (due.length > 0) {
    console.log(
      `\n${due.length} account(s) need re-auth: ${due.map((d) => d.account.label).join(', ')}`,
    );
    console.log('Run: google-mcp-doctor auth');
  }
}
