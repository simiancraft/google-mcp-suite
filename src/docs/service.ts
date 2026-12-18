import { docs, type docs_v1 } from '@googleapis/docs';
import { authorizedClient, isInvalidGrant, runAuthFlow } from '../auth/oauth.js';
import { mergeOperations } from '../lib/operation.js';
import type { ServiceDefinition } from '../lib/server.js';
import { instructions } from './instructions.js';
import { methods } from './methods/registry.js';

// Cloning this for a new service? Add that service's OAuth scopes to `SCOPES` in
// src/auth/config.ts BEFORE the first auth. The scope union is front-loaded so each
// account consents once, and Google only re-issues a refresh token on a fresh grant;
// adding a scope later forces re-consent of every account. Nothing in this file
// references scopes, which is exactly why it is easy to miss.
//
// The Docs server shipped before Google's Docs MCP toolset was available.
// The toolset reached GA on 2026-11-24. This server remains methods-only,
// with REST-sourced operations and no tools/ folder.
export const service: ServiceDefinition<docs_v1.Docs> = {
  name: 'docs',
  title: 'Google Docs (google-mcp-suite)',
  description:
    'Per-account Google Docs MCP server: document reads and creation, tab management, text editing, and styling.',
  instructions,
  operations: mergeOperations(methods),
  client: async (account) => docs({ version: 'v1', auth: await authorizedClient(account) }),
  runAuth: runAuthFlow,
  staleCredentials: isInvalidGrant,
};
