import { slides, type slides_v1 } from '@googleapis/slides';
import { authorizedClient, isInvalidGrant, runAuthFlow } from '../auth/oauth.js';
import { mergeOperations } from '../lib/operation.js';
import type { ServiceDefinition } from '../lib/server.js';
import { instructions } from './instructions.js';
import { methods } from './methods/registry.js';
import { tools } from './tools/registry.js';

export const service: ServiceDefinition<slides_v1.Slides> = {
  name: 'slides',
  title: 'Google Slides (google-mcp-suite)',
  description: 'Per-account Google Slides MCP server for presentations and pages.',
  instructions,
  operations: mergeOperations(tools, methods),
  client: async (account) => slides({ version: 'v1', auth: await authorizedClient(account) }),
  runAuth: runAuthFlow,
  staleCredentials: isInvalidGrant,
};
