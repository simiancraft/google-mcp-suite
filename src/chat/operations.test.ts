import { describe } from 'bun:test';
import { pinOperationSurface } from '../lib/testing/surface-pins.js';
import { instructions } from './instructions.js';
import { methods } from './methods/registry.js';
import { tools } from './tools/registry.js';

describe('chat operations', () => {
  pinOperationSurface({
    moduleUrl: import.meta.url,
    capabilitiesTitle: 'Chat capabilities',
    instructions,
    groups: [
      { kind: 'MCP Tool', operations: tools },
      { kind: 'REST Method', operations: methods },
    ],
    toolSourcePrefix: 'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/',
    methodSourcePrefix: 'https://developers.google.com/workspace/chat/api/reference/rest/v1/',
    counts: { tools: 10, methods: 0 },
    readOnly: ['list_messages', 'search_messages', 'list_memberships'],
    destructive: ['remove_membership', 'mark_as_read', 'mark_as_unread'],
    openWorld: ['add_reaction', 'send_message'],
    nonIdempotent: ['send_message'],
  });
});
