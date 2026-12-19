import { chat } from '@googleapis/chat';
import { grantedEmail } from '../auth/identity.js';
import { authorizedClient, isInvalidGrant, runAuthFlow } from '../auth/oauth.js';
import { mergeOperations } from '../lib/operation.js';
import type { ServiceDefinition } from '../lib/server.js';
import { instructions } from './instructions.js';
import { chatAccount } from './lib/account.js';
import { methods } from './methods/registry.js';
import type { ChatClient } from './operation.js';
import { tools } from './tools/registry.js';

export const service: ServiceDefinition<ChatClient> = {
  name: 'chat',
  title: 'Google Chat (google-mcp-suite)',
  description: 'Per-account Google Chat MCP server for spaces, messages, and memberships.',
  instructions,
  operations: mergeOperations(tools, methods),
  client: async (account) => {
    const auth = await authorizedClient(account);
    // Chat has no method that names the caller, so the account is read from the same credentials.
    return {
      ...chat({ version: 'v1', auth }),
      account: async () => chatAccount(await grantedEmail(auth)),
    };
  },
  runAuth: runAuthFlow,
  staleCredentials: isInvalidGrant,
};
