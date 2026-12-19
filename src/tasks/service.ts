import { tasks, type tasks_v1 } from '@googleapis/tasks';
import { authorizedClient, isInvalidGrant, runAuthFlow } from '../auth/oauth.js';
import { mergeOperations } from '../lib/operation.js';
import type { ServiceDefinition } from '../lib/server.js';
import { instructions } from './instructions.js';
import { methods } from './methods/registry.js';
import { tools } from './tools/registry.js';

export const service: ServiceDefinition<tasks_v1.Tasks> = {
  name: 'tasks',
  title: 'Google Tasks (google-mcp-suite)',
  description: 'Per-account Google Tasks MCP server for task lists and tasks.',
  instructions,
  operations: mergeOperations(tools, methods),
  client: async (account) => tasks({ version: 'v1', auth: await authorizedClient(account) }),
  runAuth: runAuthFlow,
  staleCredentials: isInvalidGrant,
};
