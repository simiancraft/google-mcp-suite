import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { errorMessage } from '../lib/utils/error.js';
import { parseSetupOrigin } from './setup/guard.js';

export type HostCli =
  | {
      port: number;
      hostname: string;
      idleMs: number;
      token: string | undefined;
      /** Explicit account labels; undefined means the whole roster. */
      accounts: string[] | undefined;
      /** Browser origins allowed beyond the loopback ones. */
      allowOrigins: string[];
      /** The setup listener, when --setup or GOOGLE_MCP_HOST_SETUP turns it on. */
      setup: SetupCli | undefined;
    }
  | { help: string }
  | { healthcheck: { port: number } };

export type SetupCli = { port: number; hostname: string; origin: URL | undefined };

export const DEFAULT_PORT = 8765;
export const DEFAULT_SETUP_PORT = 8766;
export const DEFAULT_IDLE_MINUTES = 12 * 60;

export const usage = `google-mcp-host: every service, every account, one Streamable HTTP process

Usage:
  google-mcp-host [--port ${DEFAULT_PORT}] [--host 127.0.0.1] [--idle ${DEFAULT_IDLE_MINUTES}] [--token <secret>]
                  [--account <label>]... [--allow-origin <origin>]...
                  [--setup [--setup-port ${DEFAULT_SETUP_PORT}] [--setup-host 127.0.0.1] [--setup-origin <https-origin>]]
  google-mcp-host --healthcheck [--port ${DEFAULT_PORT}]

Serves each account's servers at http://<host>:<port>/<account>/<service>
(services: gmail, calendar, drive, docs, sheets, slides). Accounts default to
the roster (~/.google-mcp/accounts.json, or the tokens on disk); --account
narrows it and may repeat.

  --port            TCP port (default ${DEFAULT_PORT})
  --host            interface to bind (default 127.0.0.1; bind anything else only with --token)
  --idle            minutes before an idle session is closed (minimum 1; default ${DEFAULT_IDLE_MINUTES})
  --token           bearer token every request must carry (default: $GOOGLE_MCP_HOST_TOKEN,
                    or the contents of the file named by $GOOGLE_MCP_HOST_TOKEN_FILE)
  --account         serve only this account label (repeatable)
  --allow-origin    a browser origin (scheme://host[:port]) allowed to call the host
                    (repeatable); requests carrying any other Origin are refused, and on
                    a non-loopback bind every Origin is refused unless listed here
  --setup           also open the setup page, a separate listener where an operator signs in
                    with a code from this log (default: $GOOGLE_MCP_HOST_SETUP=1 turns it on)
  --setup-port      the setup listener's port (default ${DEFAULT_SETUP_PORT}; must differ from --port)
  --setup-host      the setup listener's interface (default 127.0.0.1); browsers must still reach
                    it through a loopback address, such as a published port or an SSH tunnel
  --setup-origin    the https origin a TLS proxy serves setup on (default:
                    $GOOGLE_MCP_HOST_SETUP_ORIGIN); plain http is refused
  --healthcheck     probe GET /healthz on 127.0.0.1:<port> and exit 0 when the host
                    answers, 1 otherwise (loopback peers only; no token needed)
  --help            this text`;

/** An origin exactly as a browser sends it: `scheme://host[:port]`, http or https, nothing else. */
function origin(raw: string): string {
  let parsed: URL | undefined;
  try {
    parsed = new URL(raw);
  } catch {
    parsed = undefined;
  }
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== raw) {
    throw new Error(
      `--allow-origin must be an http or https origin such as https://app.example, got ${JSON.stringify(raw)}`,
    );
  }
  return raw;
}

/**
 * The bearer token from exactly one source: --token, GOOGLE_MCP_HOST_TOKEN, or
 * the file GOOGLE_MCP_HOST_TOKEN_FILE names (a Docker or systemd secret; the
 * surrounding whitespace, such as a trailing newline, is dropped).
 */
function bearerToken(flag: string | undefined, env: NodeJS.ProcessEnv): string | undefined {
  const file = env['GOOGLE_MCP_HOST_TOKEN_FILE']?.trim();
  if (!file) return flag ?? env['GOOGLE_MCP_HOST_TOKEN'];
  if (flag !== undefined || env['GOOGLE_MCP_HOST_TOKEN'] !== undefined) {
    throw new Error(
      'GOOGLE_MCP_HOST_TOKEN_FILE is set alongside --token or GOOGLE_MCP_HOST_TOKEN; use one source',
    );
  }
  try {
    return readFileSync(file, 'utf8').trim();
  } catch (error) {
    throw new Error(`cannot read GOOGLE_MCP_HOST_TOKEN_FILE (${errorMessage(error)})`);
  }
}

/** GOOGLE_MCP_HOST_SETUP as a switch: 1, true, yes, or on; unset, empty, 0, false, no, or off. */
function setupSwitch(raw: string | undefined): boolean {
  const value = (raw ?? '').trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(value)) return true;
  if (['', '0', 'false', 'no', 'off'].includes(value)) return false;
  throw new Error(`GOOGLE_MCP_HOST_SETUP must be 1 or 0, got ${JSON.stringify(raw)}`);
}

type SetupValues = {
  setup?: boolean | undefined;
  'setup-port'?: string | undefined;
  'setup-host'?: string | undefined;
  'setup-origin'?: string | undefined;
};

function setupCli(values: SetupValues, env: NodeJS.ProcessEnv, port: number): SetupCli | undefined {
  if (!values.setup && !setupSwitch(env['GOOGLE_MCP_HOST_SETUP'])) {
    const stray = (['setup-port', 'setup-host', 'setup-origin'] as const).find(
      (flag) => values[flag] !== undefined,
    );
    if (stray) throw new Error(`--${stray} needs --setup (or GOOGLE_MCP_HOST_SETUP=1)`);
    return undefined;
  }
  const setupPort =
    values['setup-port'] === undefined
      ? DEFAULT_SETUP_PORT
      : nonNegativeInt('setup-port', values['setup-port']);
  if (setupPort !== 0 && setupPort === port) {
    throw new Error('--setup-port must differ from --port; setup never shares the MCP listener');
  }
  const rawOrigin = values['setup-origin'] ?? env['GOOGLE_MCP_HOST_SETUP_ORIGIN']?.trim();
  return {
    port: setupPort,
    hostname: values['setup-host'] ?? '127.0.0.1',
    origin: rawOrigin ? parseSetupOrigin(rawOrigin) : undefined,
  };
}

function nonNegativeInt(name: string, raw: string): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`--${name} must be a non-negative integer, got ${JSON.stringify(raw)}`);
  }
  return value;
}

/** Parse the host's argv (without node and script). Throws on a bad value or an unknown flag. */
export function parse(argv: string[], env: NodeJS.ProcessEnv = process.env): HostCli {
  const { values } = parseArgs({
    args: argv,
    options: {
      port: { type: 'string' },
      host: { type: 'string' },
      idle: { type: 'string' },
      token: { type: 'string' },
      account: { type: 'string', multiple: true },
      'allow-origin': { type: 'string', multiple: true },
      setup: { type: 'boolean' },
      'setup-port': { type: 'string' },
      'setup-host': { type: 'string' },
      'setup-origin': { type: 'string' },
      healthcheck: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
    strict: true,
    allowPositionals: false,
  });
  if (values.help) return { help: usage };
  const port = values.port === undefined ? DEFAULT_PORT : nonNegativeInt('port', values.port);
  // The probe needs only the port: it must not fail on configuration the
  // running host would refuse at startup anyway.
  if (values.healthcheck) return { healthcheck: { port } };
  const idle =
    values.idle === undefined ? DEFAULT_IDLE_MINUTES : nonNegativeInt('idle', values.idle);
  if (idle < 1) throw new Error('--idle must be at least 1 minute');
  // GOOGLE_MCP_TOKEN names one token file for every account, so each account
  // the host serves would act through that single grant.
  if (env['GOOGLE_MCP_TOKEN']?.trim()) {
    throw new Error(
      'GOOGLE_MCP_TOKEN is set; the host serves each account from tokens/<account>.json, so unset it',
    );
  }
  const token = bearerToken(values.token, env);
  // A set but empty token would accept `Authorization: Bearer ` with nothing after it.
  if (token?.trim() === '') {
    throw new Error(
      'the bearer token is empty; set a nonempty --token, GOOGLE_MCP_HOST_TOKEN, or GOOGLE_MCP_HOST_TOKEN_FILE',
    );
  }
  return {
    port,
    hostname: values.host ?? '127.0.0.1',
    idleMs: idle * 60_000,
    token,
    accounts: values.account,
    allowOrigins: (values['allow-origin'] ?? []).map(origin),
    setup: setupCli(values, env, port),
  };
}
