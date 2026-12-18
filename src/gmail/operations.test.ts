import { describe, expect, it } from 'bun:test';
import { z } from 'zod';
import { pinOperationSurface } from '../lib/testing/surface-pins.js';
import { instructions } from './instructions.js';
import { methods } from './methods/registry.js';
import { tools } from './tools/registry.js';

describe('gmail operations', () => {
  it('advertises a single unpaginated label catalog', () => {
    const { input, output } = tools.list_labels.schema;
    expect(z.toJSONSchema(input)).toMatchObject({ properties: {}, additionalProperties: false });
    expect(input.parse({})).toEqual({});
    for (const args of [{ pageSize: 10 }, { pageToken: 'next' }]) {
      expect(input.safeParse(args).success).toBe(false);
    }
    expect(Object.keys(z.toJSONSchema(output).properties ?? {})).toEqual(['labels']);
    expect(JSON.stringify(z.toJSONSchema(output))).not.toContain('nextPageToken');
  });

  pinOperationSurface({
    moduleUrl: import.meta.url,
    capabilitiesTitle: 'Gmail capabilities',
    instructions,
    groups: [
      { kind: 'MCP Tool', operations: tools },
      { kind: 'REST Method', operations: methods },
    ],
    toolSourcePrefix: 'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/',
    methodSourcePrefix: 'https://developers.google.com/workspace/gmail/api/reference/rest/v1/',
    counts: { tools: 10, methods: 57 },
    readOnly: [
      'download_attachment',
      'get_auto_forwarding',
      'get_cse_identity',
      'get_cse_keypair',
      'get_draft',
      'get_filter',
      'get_forwarding_address',
      'get_imap',
      'get_label',
      'get_language',
      'get_message',
      'get_pop',
      'get_profile',
      'get_send_as',
      'get_smime_info',
      'get_thread',
      'get_vacation',
      'list_cse_identities',
      'list_cse_keypairs',
      'list_drafts',
      'list_filters',
      'list_forwarding_addresses',
      'list_history',
      'list_labels',
      'list_messages',
      'list_send_as',
      'list_smime_info',
      'search_threads',
    ],
    destructive: [
      'batch_delete_messages',
      'batch_modify_messages',
      'create_filter',
      'delete_cse_identity',
      'delete_draft',
      'delete_filter',
      'delete_label',
      'delete_message',
      'delete_smime_info',
      'delete_thread',
      'disable_cse_keypair',
      'obliterate_cse_keypair',
      'send_draft',
      'send_message',
      'trash_message',
      'trash_thread',
      'unlabel_message',
      'unlabel_thread',
      'update_imap',
      'update_pop',
      'update_vacation',
    ],
    openWorld: ['send_draft', 'send_message', 'update_vacation'],
    nonIdempotent: [
      'add_smime_info',
      'create_cse_identity',
      'create_cse_keypair',
      'create_draft',
      'create_filter',
      'create_label',
      'import_message',
      'insert_message',
      'send_draft',
      'send_message',
    ],
  });
});
