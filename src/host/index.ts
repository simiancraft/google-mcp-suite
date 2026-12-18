#!/usr/bin/env node
import { loadAccounts } from '../auth/accounts.js';
import { errorMessage } from '../lib/utils/error.js';
import { type HostCli, parse, usage } from './cli.js';
import { probeHealth } from './health.js';
import { type Host, host } from './host.js';
import { services } from './services.js';
import { type Setup, setup } from './setup/setup.js';

let cli: HostCli;
try {
  cli = parse(process.argv.slice(2));
} catch (error) {
  console.error(`${errorMessage(error)}\n\n${usage}`);
  process.exit(1);
}
if ('help' in cli) {
  console.log(cli.help);
  process.exit(0);
}
if ('healthcheck' in cli) {
  process.exit((await probeHealth(cli.healthcheck.port)) ? 0 : 1);
}

// An explicit --account list is fixed; otherwise the roster is read again
// whenever a session opens, so accounts authorized later are served.
const accounts = (): readonly string[] =>
  cli.accounts ?? loadAccounts().map((account) => account.label);
// With setup on, the host starts empty and serves accounts as they are authorized.
if (accounts().length === 0 && !cli.setup) {
  console.error(
    'google-mcp-host: no accounts to serve. Authorize one with `google-mcp-doctor auth <account>`, pass --account, or start with --setup.',
  );
  process.exit(1);
}

let running: Host;
let setupListener: Setup | undefined;
try {
  running = await host({
    services,
    accounts,
    hostname: cli.hostname,
    port: cli.port,
    idleMs: cli.idleMs,
    allowOrigins: cli.allowOrigins,
    ...(cli.token === undefined ? {} : { token: cli.token }),
  });
} catch (error) {
  const message =
    error instanceof Error && 'code' in error && error.code === 'EADDRINUSE'
      ? `port ${cli.port} is in use; a google-mcp-host is probably already running; point clients at it`
      : errorMessage(error);
  console.error(`google-mcp-host: ${message}`);
  process.exit(1);
}
if (cli.setup) {
  try {
    setupListener = await setup({
      hostname: cli.setup.hostname,
      port: cli.setup.port,
      onAccountRemoved: running.closeAccount,
      ...(cli.setup.origin ? { origin: cli.setup.origin } : {}),
    });
  } catch (error) {
    console.error(`google-mcp-host: setup on port ${cli.setup.port}: ${errorMessage(error)}`);
    await running.close();
    process.exit(1);
  }
}
for (const account of accounts()) {
  for (const service of Object.keys(services)) {
    console.error(`  ${running.url}/${account}/${service}`);
  }
}

const stop = () => {
  void Promise.all([running.close(), setupListener?.close()]).then(() => process.exit(0));
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
