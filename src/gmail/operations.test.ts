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

  it('serves the eleven names Google published as GA tools from the toolset alone', () => {
    for (const name of [
      'get_message',
      'get_draft',
      'send_message',
      'update_draft',
      'update_label',
      'create_filter',
      'list_filters',
      'trash_message',
      'trash_thread',
      'untrash_message',
      'untrash_thread',
    ]) {
      expect(tools).toHaveProperty(name);
      expect(methods).not.toHaveProperty(name);
    }
    expect(tools.update_label.schema.input.shape).toHaveProperty('displayName');
    expect(tools.update_label.schema.input.shape).not.toHaveProperty('name');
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
    counts: { tools: 30, methods: 46 },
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
      'apply_sensitive_message_label',
      'apply_sensitive_thread_label',
      'batch_delete_messages',
      'batch_modify_messages',
      'delete_cse_identity',
      'delete_draft',
      'delete_filter',
      'delete_label',
      'delete_message',
      'delete_smime_info',
      'delete_thread',
      'disable_cse_keypair',
      'mark_message_spam',
      'mark_thread_spam',
      'obliterate_cse_keypair',
      'send_draft',
      'trash_message',
      'trash_thread',
      'unlabel_message',
      'unlabel_thread',
      'update_imap',
      'update_pop',
      'update_vacation',
    ],
    openWorld: ['forward', 'reply', 'send_draft', 'send_message', 'update_vacation'],
    nonIdempotent: [
      'add_smime_info',
      'create_cse_identity',
      'create_cse_keypair',
      'create_draft',
      'create_label',
      'forward',
      'import_message',
      'insert_message',
      'reply',
      'send_draft',
      'send_message',
      'update_draft',
      'update_label',
    ],
  });
});

it('advertises thread links and counts and limits search previews to messages', () => {
  const thread = tools.get_thread.schema.output;
  expect(thread.shape).not.toHaveProperty('snippet');
  const value = {
    id: 'T',
    messages: [],
    viewUrl: 'https://mail.google.com/mail/#all/T',
    messageCount: 0,
  };
  expect(thread.parse(value)).toEqual(value);
  const search = tools.search_threads.schema.output.shape.threads.element;
  expect(search.shape).not.toHaveProperty('snippet');
  expect(search.parse({ id: 'T' })).toEqual({ id: 'T' });
  const preview = {
    ...value,
    messageCount: 1,
    messages: [{ id: 'M', subject: 'Hi', snippet: 'preview' }],
  };
  expect(search.parse(preview)).toEqual(preview);
});

it('advertises optional GA message fields on get_thread', () => {
  const message = tools.get_thread.schema.output.shape.messages.element;
  const fields = {
    bccRecipients: [{ address: 'b@example.com' }],
    attachments: [{ id: 'A', mimeType: 'image/png', filename: '', partId: '0' }],
    labelIds: [],
    raw: '',
    threadId: 'T',
    internalDate: '0',
    sizeEstimate: 0,
    viewUrl: 'https://mail.google.com/mail/#all/M',
    addressDisplayNames: [{ emailAddress: 'b@example.com', displayName: 'Bob' }],
    originalMessageId: 'original',
  };
  expect(message.parse({ id: 'M' })).toEqual({ id: 'M' });
  expect(message.parse({ id: 'M', ...fields })).toEqual({ id: 'M', ...fields });
  expect(message.safeParse({ id: 'M', sizeEstimate: 0.5 }).success).toBe(false);
});

it('advertises the shared draft fields and read-only listing hints', () => {
  const draft = tools.create_draft.schema.output;
  expect(tools.list_drafts.schema.output.shape.drafts.element).toBe(draft);
  const fields = {
    id: 'D',
    messageId: 'M',
    sender: { address: 'a@example.com' },
    snippet: '',
    labelIds: [],
    raw: '',
    viewUrl: 'https://mail.google.com/mail/#drafts/T',
  };
  expect(draft.parse(fields)).toEqual(fields);
  expect(tools.list_drafts.annotations).toEqual({
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: false,
  });
});

it('advertises empty outputs for label and spam operations', () => {
  for (const tool of [
    tools.label_message,
    tools.unlabel_message,
    tools.label_thread,
    tools.unlabel_thread,
    tools.apply_sensitive_message_label,
    tools.apply_sensitive_thread_label,
    tools.mark_message_spam,
    tools.unmark_message_spam,
    tools.mark_thread_spam,
    tools.unmark_thread_spam,
  ]) {
    expect(Object.keys(tool.schema.output.shape)).toEqual([]);
  }
});

it('requires only a message ID for both message spam tools', () => {
  for (const tool of [tools.mark_message_spam, tools.unmark_message_spam]) {
    const input = tool.schema.input;
    expect(input.parse({ messageId: 'M1' })).toEqual({ messageId: 'M1' });
    expect(input.safeParse({}).success).toBe(false);
    expect(input.safeParse({ messageId: 'M1', threadId: 'T1' }).success).toBe(false);
  }
});
