import { expect, it } from 'bun:test';
import type { chat_v1 } from '@googleapis/chat';
import { handler } from './handler.js';
import { schema } from './schema.js';

const conversationId = 'spaces/ABC';
const threadId = 'spaces/ABC/threads/T';
const startTime = '2026-01-01T00:00:00Z';
const endTime = '2026-02-01T00:00:00Z';

function stub(data: chat_v1.Schema$ListMessagesResponse) {
  const calls: unknown[] = [];
  const chat = {
    spaces: {
      messages: {
        list: async (params: unknown) => {
          calls.push(params);
          return { data };
        },
      },
    },
  } as unknown as chat_v1.Chat;
  return { chat, calls };
}

it('lists one conversation newest first with the hosted default size', async () => {
  const { chat, calls } = stub({});
  expect(schema.output.parse(await handler(chat, { conversationId }))).toEqual({ messages: [] });
  expect(calls).toEqual([
    {
      parent: conversationId,
      orderBy: 'create_time DESC',
      markupSyntax: 'MARKUP_SYNTAX_MARKDOWN',
      pageSize: 20,
    },
  ]);
});

it('combines strict bounds with a thread and preserves pagination after removing private messages', async () => {
  const { chat, calls } = stub({
    messages: [{ privateMessageViewer: { name: 'users/me' } }],
    nextPageToken: 'more',
  });
  const result = await handler(chat, {
    conversationId,
    threadId,
    startTime,
    endTime,
    pageToken: 'opaque',
    pageSize: 51,
  });
  expect(calls).toEqual([
    {
      parent: conversationId,
      orderBy: 'create_time DESC',
      markupSyntax: 'MARKUP_SYNTAX_MARKDOWN',
      pageSize: 50,
      pageToken: 'opaque',
      filter: `create_time > "${startTime}" AND create_time < "${endTime}" AND thread.name = ${threadId}`,
    },
  ]);
  expect(schema.output.parse(result)).toEqual({ messages: [], nextPageToken: 'more' });
});

it('rejects foreign or malformed thread names before listing', async () => {
  const { chat, calls } = stub({});
  for (const id of ['spaces/other/threads/T', `${threadId} OR x`]) {
    await expect(handler(chat, { conversationId, threadId: id })).rejects.toThrow('threadId');
  }
  expect(calls).toEqual([]);
});

it('projects messages including forwarded files and reactions', async () => {
  const messageId = 'spaces/ABC/messages/M';
  const file = {
    name: `${messageId}/attachments/A`,
    contentName: 'a',
    contentType: 'text/plain',
    source: 'DRIVE_FILE',
    driveDataRef: { driveFileId: 'D' },
  };
  const attachment = {
    attachmentId: file.name,
    filename: 'a',
    mimeType: 'text/plain',
    source: 'DRIVE_FILE' as const,
    driveFileId: 'D',
  };
  const { chat } = stub({
    messages: [
      {
        name: messageId,
        thread: { name: threadId },
        formattedText: '**hi**',
        text: 'hi',
        threadReply: false,
        createTime: endTime,
        sender: { name: 'users/1', displayName: 'Sam', type: 'HUMAN', email: 'sam@example.org' },
        attachment: [file],
        emojiReactionSummaries: [
          { emoji: { unicode: '👍' }, reactionCount: 2 },
          { emoji: { customEmoji: { emojiName: ':wave:' } }, reactionCount: 1 },
        ],
        quotedMessageMetadata: {
          name: 'spaces/B/messages/Q',
          quoteType: 'FORWARD',
          lastUpdateTime: startTime,
          quotedMessageSnapshot: {
            formattedText: '**hello**',
            text: 'hello',
            sender: 'Alex',
            attachments: [file],
          },
          forwardedMetadata: { space: 'spaces/B', spaceDisplayName: 'Team' },
        },
      },
    ],
  });
  expect(schema.output.parse(await handler(chat, { conversationId }))).toStrictEqual({
    messages: [
      {
        messageId,
        threadId,
        plaintextBody: '**hi**',
        threadedReply: false,
        createTime: endTime,
        sender: {
          userId: 'users/1',
          displayName: 'Sam',
          userType: 'HUMAN',
          email: 'sam@example.org',
        },
        attachments: [attachment],
        reactionSummaries: [
          { emoji: '👍', count: 2 },
          { emoji: ':wave:', count: 1 },
        ],
        quotedMessageMetadata: {
          messageId: 'spaces/B/messages/Q',
          quoteType: 'FORWARD',
          lastUpdateTime: startTime,
          plaintextBody: '**hello**',
          sender: 'Alex',
          attachments: [attachment],
          forwardedMetadata: { conversationId: 'spaces/B', conversationDisplayName: 'Team' },
        },
      },
    ],
    nextPageToken: undefined,
  });
});

it('keeps only available fields and excludes forward-only metadata from replies', async () => {
  const { chat } = stub({
    messages: [
      {},
      {
        text: 'body',
        sender: { type: 'BOT', email: 'hidden' },
        attachment: [{ source: 'UPLOADED_CONTENT', driveDataRef: { driveFileId: 'hidden' } }, {}],
        emojiReactionSummaries: [{}],
        quotedMessageMetadata: {
          quoteType: 'REPLY',
          quotedMessageSnapshot: { text: 'plain', formattedText: '**plain**', attachments: [{}] },
          forwardedMetadata: {},
        },
      },
      { sender: { type: 'UNKNOWN' }, quotedMessageMetadata: { quoteType: 'OTHER' } },
      { quotedMessageMetadata: { quoteType: 'FORWARD', forwardedMetadata: {} } },
    ],
  });
  const result = schema.output.parse(await handler(chat, { conversationId }));
  expect(JSON.parse(JSON.stringify(result.messages))).toEqual([
    { threadId: '' },
    {
      threadId: '',
      plaintextBody: 'body',
      sender: { userType: 'APP' },
      attachments: [{ source: 'UPLOADED_CONTENT' }, {}],
      reactionSummaries: [{}],
      quotedMessageMetadata: { quoteType: 'REPLY', plaintextBody: 'plain' },
    },
    { threadId: '', sender: {}, quotedMessageMetadata: {} },
    { threadId: '', quotedMessageMetadata: { quoteType: 'FORWARD', forwardedMetadata: {} } },
  ]);
});

it('propagates a Google rejection without retrying in the handler', async () => {
  let calls = 0;
  const chat = {
    spaces: {
      messages: {
        list: async () => {
          calls++;
          throw new Error('permission denied');
        },
      },
    },
  } as unknown as chat_v1.Chat;
  await expect(handler(chat, { conversationId })).rejects.toThrow('permission denied');
  expect(calls).toBe(1);
});
