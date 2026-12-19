import { expect, it } from 'bun:test';
import type { chat_v1 } from '@googleapis/chat';
import { handler } from './handler.js';
import { schema } from './schema.js';

function stub(data: chat_v1.Schema$SearchMessagesResponse) {
  const calls: unknown[] = [];
  const chat = {
    spaces: {
      messages: {
        search: async (params: unknown) => {
          calls.push(params);
          return { data };
        },
      },
    },
  } as unknown as chat_v1.Chat;
  return { chat, calls };
}

it('requires strict criteria and supplies a filter for recent messages', async () => {
  expect(schema.input.safeParse({}).success).toBe(false);
  expect(schema.input.safeParse({ searchParameters: { typo: true } }).success).toBe(false);
  const { chat, calls } = stub({});
  expect(schema.output.parse(await handler(chat, { searchParameters: {} }))).toEqual({
    messages: [],
  });
  expect(calls).toEqual([
    {
      parent: 'spaces/-',
      requestBody: {
        filter: 'create_time >= "1970-01-01T00:00:00Z"',
        markupSyntax: 'MARKUP_SYNTAX_MARKDOWN',
        pageSize: 25,
      },
    },
  ]);
});

it('quotes literals, groups alternatives, and removes only exact start ties', async () => {
  const startTime = '2026-01-01T00:00:00Z';
  const endTime = '2026-01-02T00:00:00Z';
  const createTime = '2026-01-01T00:00:00.000000001Z';
  const { chat, calls } = stub({
    results: [
      {},
      { message: { createTime: '2025-12-31T19:00:00.000-05:00' } },
      { message: { createTime, text: 'ok' } },
      { message: { privateMessageViewer: {} } },
    ],
    nextPageToken: 'next',
  });
  const result = await handler(chat, {
    searchParameters: {
      keywords: ['two words', 'say "hi"'],
      conversationId: 'spaces/A',
      sender: 'a@example.org',
      isUnread: true,
      hasLink: true,
      startTime,
      endTime,
      mentionsMe: true,
      spaceDisplayNames: ['A', 'B C'],
      conversationTypes: ['NAMED_SPACE', 'DIRECT_MESSAGE'],
      hasAttachment: true,
    },
    pageSize: 150,
    pageToken: 'opaque',
  });
  expect(calls).toEqual([
    {
      parent: 'spaces/-',
      requestBody: {
        pageSize: 100,
        pageToken: 'opaque',
        markupSyntax: 'MARKUP_SYNTAX_MARKDOWN',
        filter: [
          '"two words"',
          String.raw`"say \"hi\""`,
          'space.name = "spaces/A"',
          'sender.name = "users/a@example.org"',
          'is_unread()',
          'has_link()',
          `create_time >= "${startTime}"`,
          `create_time < "${endTime}"`,
          'annotations.user_mentions.user.name:users/me',
          '(space.display_name:"A" OR space.display_name:"B C")',
          '(space.space_type = "SPACE" OR space.space_type = "DIRECT_MESSAGE")',
          'attachment:*',
        ].join(' AND '),
      },
    },
  ]);
  expect(schema.output.parse(result)).toEqual({
    messages: [{ threadId: '', plaintextBody: 'ok', createTime }],
    nextPageToken: 'next',
  });
});

it('keeps resource names and tokens through empty pages without inverting false flags', async () => {
  const { chat, calls } = stub({ results: [], nextPageToken: 'more' });
  const result = await handler(chat, {
    searchParameters: {
      sender: 'users/123',
      isUnread: false,
      hasLink: false,
      mentionsMe: false,
      hasAttachment: false,
      conversationTypes: ['GROUP_CHAT'],
    },
    pageSize: 3,
  });
  expect(calls).toEqual([
    {
      parent: 'spaces/-',
      requestBody: {
        pageSize: 3,
        markupSyntax: 'MARKUP_SYNTAX_MARKDOWN',
        filter: 'sender.name = "users/123" AND space.space_type = "GROUP_CHAT"',
      },
    },
  ]);
  expect(schema.output.parse(result)).toEqual({ messages: [], nextPageToken: 'more' });
});

it('rejects overlong filters before searching', async () => {
  const { chat, calls } = stub({});
  await expect(
    handler(chat, { searchParameters: { keywords: ['x'.repeat(999)] } }),
  ).rejects.toThrow('1000');
  expect(calls).toEqual([]);
});

it('propagates a Google rejection without retrying in the handler', async () => {
  let calls = 0;
  const chat = {
    spaces: {
      messages: {
        search: async () => {
          calls++;
          throw new Error('permission denied');
        },
      },
    },
  } as unknown as chat_v1.Chat;
  await expect(handler(chat, { searchParameters: {} })).rejects.toThrow('permission denied');
  expect(calls).toBe(1);
});
