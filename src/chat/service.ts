import { chat, type chat_v1 } from '@googleapis/chat';
import { authorizedClient, isInvalidGrant, runAuthFlow } from '../auth/oauth.js';
import { mergeOperations } from '../lib/operation.js';
import type { ServiceDefinition } from '../lib/server.js';
import { instructions } from './instructions.js';
import { methods } from './methods/registry.js';
import { tools } from './tools/registry.js';

export const service: ServiceDefinition<chat_v1.Chat> = {
  name: 'chat',
  title: 'Google Chat (google-mcp-suite)',
  description: 'Per-account Google Chat MCP server for spaces, messages, and memberships.',
  instructions,
  operations: mergeOperations(tools, methods),
  client: async (account) => chat({ version: 'v1', auth: await authorizedClient(account) }),
  runAuth: runAuthFlow,
  staleCredentials: isInvalidGrant,
};
