/**
 * The shared OAuth client: the `client_secret.json` every account's token is
 * issued against (the B1 model's one client).
 */
import { OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import { readJsonFile } from '../lib/utils/json.js';
import { loadConfig } from './config.js';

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

/** An `OAuth2Client` for the shared client, redirecting to `redirectUri`. */
export function oauthClient(secret: ClientSecret, redirectUri?: string): OAuth2Client {
  return new OAuth2Client(secret.client_id, secret.client_secret, redirectUri);
}
