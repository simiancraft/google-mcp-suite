import { authorizedClient, isInvalidGrant, runAuthFlow } from '../auth/oauth.js';
import { mergeOperations } from '../lib/operation.js';
import type { ServiceDefinition } from '../lib/server.js';
import type { PhotosClient } from './client.js';
import { instructions } from './instructions.js';
import { methods } from './methods/registry.js';

export const service: ServiceDefinition<PhotosClient> = {
  name: 'photos',
  title: 'Google Photos (google-mcp-suite)',
  description: 'Per-account Google Photos Picker MCP server for user-selected media.',
  instructions,
  operations: mergeOperations(methods),
  client: authorizedClient,
  runAuth: runAuthFlow,
  staleCredentials: isInvalidGrant,
};
