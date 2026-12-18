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

/** Read and validate the client secret named by the configuration. */
export function loadClientSecret(): ClientSecret {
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
  return { kind, client_id: keys.client_id, client_secret: keys.client_secret };
}

/** An `OAuth2Client` for the shared client, redirecting to `redirectUri`. */
export function oauthClient(secret: ClientSecret, redirectUri?: string): OAuth2Client {
  return new OAuth2Client(secret.client_id, secret.client_secret, redirectUri);
}
