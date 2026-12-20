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
    counts: { tools: 14, methods: 2 },
    readOnly: [
      'download_media',
      'list_messages',
      'search_messages',
      'search_conversations',
      'list_memberships',
      'get_notification_settings',
    ],
    destructive: ['remove_membership', 'mark_as_read', 'mark_as_unread'],
    openWorld: ['add_reaction', 'send_message'],
    nonIdempotent: ['create_conversation', 'send_message', 'upload_media'],
    openInputs: {
      'send_message.properties.cards.items':
        'Legacy exception, outside the forwarding rule: the card schema stays as shipped, and the handler refuses a nonempty list under user authorization, so no card is forwarded.',
    },
  });
});
