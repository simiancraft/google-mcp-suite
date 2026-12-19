/**
 * The shared OAuth client: the `client_secret.json` every account's token is
 * issued against (the B1 model's one client).
 */
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import { errorMessage } from '../lib/utils/error.js';
import { readJsonFile, writeJsonFile } from '../lib/utils/json.js';
import { loadConfig, resolveAccount, tokenPath } from './config.js';

const ClientKeys = z.object({
  client_id: z.string().optional(),
  client_secret: z.string().optional(),
  project_id: z.string().optional(),
});

/** The two shapes Google's console downloads use; everything else is rejected below. */
const ClientSecretFile = z.object({
  installed: ClientKeys.optional(),
  web: ClientKeys.optional(),
});

/**
 * `kind` records which console shape the keys came from: an `installed`
 * (Desktop app) client accepts any loopback port, while a `web` client accepts
 * only the redirect URIs registered for it.
 */
export type ClientSecret = { kind: 'installed' | 'web'; client_id: string; client_secret: string };

/** What the installed client is, without its secret: safe to show on a page or in a log. */
export type ClientSummary = { kind: 'installed' | 'web'; clientId: string; projectId?: string };

/** Read and validate the client secret named by the configuration. */
export function loadClientSecret(): ClientSecret {
  const { kind, client_id, client_secret } = readClient();
  return { kind, client_id, client_secret };
}

/**
 * The installed client's kind, id, and project, never its secret; undefined
 * when no client secret file exists. An invalid file throws as
 * `loadClientSecret` does.
 */
export function clientSummary(): ClientSummary | undefined {
  let client: ReturnType<typeof readClient>;
  try {
    client = readClient();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  return {
    kind: client.kind,
    clientId: client.client_id,
    ...(client.project_id ? { projectId: client.project_id } : {}),
  };
}

function readClient(): ClientSecret & { project_id?: string | undefined } {
  const secretPath = loadConfig().clientSecretPath;
  let raw: z.infer<typeof ClientSecretFile>;
  try {
    raw = readJsonFile(secretPath, ClientSecretFile);
  } catch (err) {
    if (err instanceof z.ZodError) {
      throw new Error(
        `Invalid OAuth client secret at ${secretPath} (expected "installed" or "web").`,
      );
    }
    throw err;
  }
  const kind = raw.installed ? 'installed' : 'web';
  const keys = raw.installed ?? raw.web;
  if (!keys?.client_id || !keys.client_secret) {
    throw new Error(
      `Invalid OAuth client secret at ${secretPath} (expected "installed" or "web").`,
    );
  }
  return {
    kind,
    client_id: keys.client_id,
    client_secret: keys.client_secret,
    project_id: keys.project_id,
  };
}

const NonEmptyKeys = z.object({
  client_id: z.string().trim().min(1),
  client_secret: z.string().trim().min(1),
  project_id: z.string().trim().min(1).optional(),
});

/** A console download: exactly one of `installed` or `web`, each with a non-empty id and secret. */
const Upload = z
  .object({ installed: NonEmptyKeys.optional(), web: NonEmptyKeys.optional() })
  .refine((upload) => (upload.installed === undefined) !== (upload.web === undefined));

/** What `installClientSecret` did: created the file, or rotated the same client's secret. */
export type Installed = { action: 'installed' | 'rotated'; client: ClientSummary };

/**
 * Install `raw` (the JSON Google's console downloads) as the shared OAuth
 * client, from the host's setup page. It writes only into an empty install
 * (no client file yet; created exclusively) or for the same `client_id` (a
 * rotated secret). A different client would leave every saved token issued
 * against the old one, so switching clients means replacing the file on
 * disk. The file holds only the fields the suite reads.
 */
export function installClientSecret(raw: string): Installed {
  let parsed: z.infer<typeof Upload>;
  try {
    parsed = Upload.parse(JSON.parse(raw));
  } catch {
    throw new Error(
      'That is not an OAuth client JSON: expected exactly one of "installed" or "web", each with a client_id and client_secret.',
    );
  }
  const kind = parsed.installed ? 'installed' : 'web';
  const keys = (parsed.installed ?? parsed.web) as z.infer<typeof NonEmptyKeys>;
  const config = loadConfig();
  const secretPath = config.clientSecretPath;
  const client: ClientSummary = {
    kind,
    clientId: keys.client_id,
    ...(keys.project_id ? { projectId: keys.project_id } : {}),
  };
  const file = {
    [kind]: {
      client_id: keys.client_id,
      client_secret: keys.client_secret,
      ...(keys.project_id ? { project_id: keys.project_id } : {}),
    },
  };
  if (!existsSync(secretPath)) {
    // Create the config directory, never a directory GOOGLE_MCP_CLIENT_SECRET names.
    if (path.dirname(secretPath) === config.dir) {
      mkdirSync(config.dir, { recursive: true, mode: 0o700 });
    }
    write(secretPath, file, true);
    return { action: 'installed', client };
  }
  let current: ClientSecret;
  try {
    current = loadClientSecret();
  } catch (error) {
    throw new Error(
      `The installed client file cannot be read (${errorMessage(error)}); replace it on disk.`,
    );
  }
  if (current.client_id !== keys.client_id) {
    throw new Error(
      `A different OAuth client is installed (${current.client_id}); every saved token was issued against it. To switch clients, replace ${secretPath} on disk and authorize each account again.`,
    );
  }
  write(secretPath, file, false);
  return { action: 'rotated', client };
}

function write(secretPath: string, file: unknown, exclusive: boolean): void {
  try {
    writeJsonFile(secretPath, file, { exclusive });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EROFS' || code === 'EACCES' || code === 'EPERM') {
      throw new Error(`${secretPath} is not writable here (${code}); replace it on disk.`);
    }
    throw error;
  }
}

const StoredToken = z.object({
  refresh_token: z.string().optional(),
  access_token: z.string().optional(),
});

/** Google's token revocation endpoint (RFC 7009 section 2.1). */
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

/**
 * Revoke `account`'s grant at Google with its stored refresh token (or
 * access token). Google's revocation removes every scope the Google account
 * granted to the Cloud project, for every client registered in it, so every
 * install sharing the project loses that account. The token file is left in
 * place; removing it is `removeAccount`.
 *
 * The token goes in a form-encoded POST body, never the URL, so no proxy log
 * or transport error that names the request carries it. One attempt: the
 * setup page asks the person to try again. A failure rethrows a new error
 * holding only the message, with the token removed from it.
 */
export async function revokeToken(account: string): Promise<void> {
  const config = loadConfig();
  if (config.tokenOverride !== undefined) {
    throw new Error('GOOGLE_MCP_TOKEN names one token file for every account; unset it first.');
  }
  const label = resolveAccount(account, config);
  const stored = readJsonFile(tokenPath(label, config), StoredToken);
  const token = stored.refresh_token ?? stored.access_token;
  if (!token) throw new Error(`${label} has no stored token to revoke.`);
  const client = oauthClient(loadClientSecret());
  try {
    await client.transporter.request({
      url: REVOKE_URL,
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      data: new URLSearchParams({ token }).toString(),
    });
  } catch (error) {
    // The library's error object holds the request, body included; only the
    // scrubbed message leaves.
    throw new Error(withoutToken(errorMessage(error), token));
  }
}

/**
 * `message` with `token` replaced, as written and in both URL encodings, and
 * with the value of any `token=` parameter replaced, so an error that quotes
 * the request or an echoed body cannot carry the token out.
 */
function withoutToken(message: string, token: string): string {
  const formEncoded = new URLSearchParams({ token }).toString().slice('token='.length);
  let scrubbed = message;
  for (const spelling of [token, encodeURIComponent(token), formEncoded]) {
    scrubbed = scrubbed.replaceAll(spelling, '[redacted]');
  }
  // A token, raw or URL-encoded, uses only these characters.
  return scrubbed.replace(/(token=)[\w.~%+/=-]+/gi, '$1[redacted]');
}

/** An `OAuth2Client` for the shared client, redirecting to `redirectUri`. */
export function oauthClient(secret: ClientSecret, redirectUri?: string): OAuth2Client {
  return new OAuth2Client(secret.client_id, secret.client_secret, redirectUri);
}
