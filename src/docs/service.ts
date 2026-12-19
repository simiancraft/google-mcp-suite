import { docs } from '@googleapis/docs';
import { drive } from '@googleapis/drive';
import { authorizedClient, isInvalidGrant, runAuthFlow } from '../auth/oauth.js';
import { mergeOperations } from '../lib/operation.js';
import type { ServiceDefinition } from '../lib/server.js';
import { instructions } from './instructions.js';
import { methods } from './methods/registry.js';
import type { DocsClient } from './operation.js';
import { tools } from './tools/registry.js';

// Cloning this for a new service? Add that service's OAuth scopes to `SCOPES` in
// src/auth/config.ts BEFORE the first auth. The scope union is front-loaded so each
// account consents once, and Google only re-issues a refresh token on a fresh grant;
// adding a scope later forces re-consent of every account. Nothing in this file
// references scopes, which is exactly why it is easy to miss.
export const service: ServiceDefinition<DocsClient> = {
  name: 'docs',
  title: 'Google Docs (google-mcp-suite)',
  description:
    'Per-account Google Docs MCP server: document reads and creation, tab management, text editing, and styling.',
  instructions,
  operations: mergeOperations(tools, methods),
  client: async (account) => {
    const auth = await authorizedClient(account);
    return { ...docs({ version: 'v1', auth }), comments: drive({ version: 'v3', auth }).comments };
  },
  runAuth: runAuthFlow,
  staleCredentials: isInvalidGrant,
};
