import { expect, it } from 'bun:test';
import type { chat_v1 } from '@googleapis/chat';
import { handler } from './handler.js';
import { schema } from './schema.js';

const conversationId = 'spaces/ABC';
const threadId = 'spaces/ABC/threads/T';
const messageText = 'Build **passed**';
const markupSyntax = 'MARKUP_SYNTAX_MARKDOWN';

function stub(create: (params: unknown) => Promise<{ data: chat_v1.Schema$Message }>) {
  const calls: unknown[] = [];
  const chat = {
    spaces: {
      messages: {
        create: async (params: unknown) => {
          calls.push(params);
          return create(params);
        },
      },
    },
  } as unknown as chat_v1.Chat;
  return { chat, calls };
}

const echo = (data: chat_v1.Schema$Message = {}) => stub(async () => ({ data }));

it('sends Markdown text to the conversation as a new thread and projects the created message', async () => {
  const { chat, calls } = echo({
    name: 'spaces/ABC/messages/M',
    thread: { name: 'spaces/ABC/threads/NEW' },
    text: 'Build passed',
    formattedText: messageText,
    sender: { name: 'users/1', displayName: 'Ada', email: 'ada@example.com', type: 'HUMAN' },
    createTime: '2026-12-19T00:00:00Z',
    threadReply: false,
  });
  const result = await handler(chat, { conversationId, messageText });
  expect(calls).toEqual([
    { parent: conversationId, requestBody: { text: messageText, markupSyntax } },
  ]);
  expect(schema.output.parse(result)).toEqual({
    message: {
      messageId: 'spaces/ABC/messages/M',
      threadId: 'spaces/ABC/threads/NEW',
      plaintextBody: messageText,
      sender: {
        userId: 'users/1',
        displayName: 'Ada',
        email: 'ada@example.com',
        userType: 'HUMAN',
      },
      createTime: '2026-12-19T00:00:00Z',
      threadedReply: false,
    },
  });
});

it('replies in the named thread or fails, never falling back to a new thread', async () => {
  const { chat, calls } = echo({
    name: 'spaces/ABC/messages/R',
    thread: { name: threadId },
    threadReply: true,
  });
  const result = await handler(chat, { conversationId, threadId, messageText });
  expect(calls).toEqual([
    {
      parent: conversationId,
      messageReplyOption: 'REPLY_MESSAGE_OR_FAIL',
      requestBody: { text: messageText, markupSyntax, thread: { name: threadId } },
    },
  ]);
  expect(schema.output.parse(result)).toEqual({
    message: { messageId: 'spaces/ABC/messages/R', threadId, threadedReply: true },
  });
});

it('parses a sparse created message', async () => {
  const { chat } = echo();
  const result = await handler(chat, { conversationId, messageText });
  expect(schema.output.parse(result)).toEqual({ message: { threadId: '' } });
});

it('rejects a malformed destination before sending', async () => {
  const { chat, calls } = echo();
  for (const id of ['ABC', 'spaces/ABC/messages/M', 'spaces/ABC?requestId=1', 'spaces/A B', '']) {
    await expect(handler(chat, { conversationId: id, messageText })).rejects.toThrow(
      'conversationId',
    );
  }
  expect(calls).toEqual([]);
});

it('rejects a foreign or malformed thread before sending', async () => {
  const { chat, calls } = echo();
  for (const id of ['spaces/OTHER/threads/T', 'spaces/ABC/threads/T/x', 'threads/T', '']) {
    await expect(handler(chat, { conversationId, threadId: id, messageText })).rejects.toThrow(
      'threadId',
    );
  }
  expect(calls).toEqual([]);
});

it('refuses cards before sending and treats an empty list as none', async () => {
  const { chat, calls } = echo();
  await expect(
    handler(chat, { conversationId, messageText, cards: [{ name: 'card' }] }),
  ).rejects.toThrow('cards are not supported');
  expect(calls).toEqual([]);
  await handler(chat, { conversationId, messageText, cards: [] });
  expect(calls).toEqual([
    { parent: conversationId, requestBody: { text: messageText, markupSyntax } },
  ]);
});

it('refuses a mention of all users in every spelling before sending', async () => {
  const { chat, calls } = echo();
  for (const text of [
    'Heads up <users/all>',
    'Heads up <chat-user data-user="users/all">',
    'Heads up <CHAT-USER data-user="users/all" />',
    "Heads up <chat-user data-user='users/all'/>",
    'Heads up <chat-user data-user=users/all>',
    'Heads up @all',
    '@All: the build passed.',
    'Thanks (@all)',
  ]) {
    await expect(handler(chat, { conversationId, messageText: text })).rejects.toThrow(
      'must not mention all users',
    );
  }
  expect(calls).toEqual([]);
});

it('sends a longer name that only begins with all', async () => {
  const { chat, calls } = echo();
  const texts = [
    'Ask <chat-user data-user="users/allison@example.com">',
    'Ask <chat-user data-user="users/all.hands@example.com" />',
    'Ask <chat-user data-user="users/all-staff@example.com" />',
    'Ask <users/allison@example.com>',
    'Ask @allison or @all-hands',
    'Write to me@all.example',
  ];
  for (const text of texts) await handler(chat, { conversationId, messageText: text });
  expect(calls).toEqual(
    texts.map((text) => ({ parent: conversationId, requestBody: { text, markupSyntax } })),
  );
});

// A million characters of unclosed tags: a guard that rescans the text once per tag runs for
// tens of seconds here, far past the test timeout.
it('refuses a flood of unclosed chat-user tags promptly, before sending', async () => {
  const { chat, calls } = echo();
  const flood = '<chat-user '.repeat(90_910).slice(0, 1_000_000);
  const started = performance.now();
  await expect(handler(chat, { conversationId, messageText: flood })).rejects.toThrow(
    'at most 10 mentions',
  );
  expect(performance.now() - started).toBeLessThan(1000);
  expect(calls).toEqual([]);
});

it('reads a flood of unclosed users tokens promptly, as text with no mention', async () => {
  const { chat, calls } = echo();
  const flood = '<users/'.repeat(142_858).slice(0, 1_000_000);
  const started = performance.now();
  await handler(chat, { conversationId, messageText: flood });
  expect(performance.now() - started).toBeLessThan(1000);
  expect(calls).toEqual([{ parent: conversationId, requestBody: { text: flood, markupSyntax } }]);
});

it('allows ten mentions and refuses an eleventh before sending', async () => {
  const { chat, calls } = echo();
  const mentions = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      i % 2 ? `<users/${i}>` : `<chat-user data-email="u${i}@example.com">`,
    ).join(' ');
  await expect(handler(chat, { conversationId, messageText: mentions(11) })).rejects.toThrow(
    'at most 10 mentions',
  );
  expect(calls).toEqual([]);
  await handler(chat, { conversationId, messageText: mentions(10) });
  expect(calls).toEqual([
    { parent: conversationId, requestBody: { text: mentions(10), markupSyntax } },
  ]);
});

it('maps inline citations and footer sources onto message elements, field by field', async () => {
  const { chat, calls } = echo();
  const text = 'A <chat-citation data-id="c_1">claim</chat-citation>';
  await handler(chat, {
    conversationId,
    messageText: text,
    inlineCitations: [
      {
        id: 'c_1',
        citedSources: [
          {
            title: 'Full',
            url: 'https://example.com/full',
            snippet: 'An excerpt',
            imageUrl: 'https://example.com/full.png',
            footer: 'example.com',
          },
          { title: 'Bare', url: 'http://example.com/bare' },
        ],
      },
    ],
    footerCitedSources: [
      { title: 'Snippet', url: 'https://example.com/s', snippet: 'Only text' },
      { title: 'Image', url: 'https://example.com/i', imageUrl: 'https://example.com/i.png' },
      { title: 'Footer', url: 'https://example.com/f', footer: 'Only footer' },
    ],
  });
  expect(calls).toEqual([
    {
      parent: conversationId,
      requestBody: {
        text,
        markupSyntax,
        elements: {
          citations: [
            {
              id: 'c_1',
              citedSources: [
                {
                  title: 'Full',
                  uri: 'https://example.com/full',
                  snippet: {
                    text: 'An excerpt',
                    imagePreview: { imageUri: 'https://example.com/full.png' },
                  },
                  footer: { text: 'example.com' },
                },
                { title: 'Bare', uri: 'http://example.com/bare' },
              ],
            },
          ],
          citedSources: [
            { title: 'Snippet', uri: 'https://example.com/s', snippet: { text: 'Only text' } },
            {
              title: 'Image',
              uri: 'https://example.com/i',
              snippet: { imagePreview: { imageUri: 'https://example.com/i.png' } },
            },
            { title: 'Footer', uri: 'https://example.com/f', footer: { text: 'Only footer' } },
          ],
        },
      },
    },
  ]);
});

it('sends only the citation list that was given and no elements for empty lists', async () => {
  const source = { title: 'S', url: 'https://example.com' };
  const sent = { title: 'S', uri: 'https://example.com' };
  const { chat, calls } = echo();
  await handler(chat, {
    conversationId,
    messageText,
    inlineCitations: [{ id: 'a', citedSources: [source] }],
  });
  await handler(chat, { conversationId, messageText, footerCitedSources: [source] });
  await handler(chat, { conversationId, messageText, inlineCitations: [], footerCitedSources: [] });
  const body = { text: messageText, markupSyntax };
  expect(calls).toEqual([
    {
      parent: conversationId,
      requestBody: { ...body, elements: { citations: [{ id: 'a', citedSources: [sent] }] } },
    },
    { parent: conversationId, requestBody: { ...body, elements: { citedSources: [sent] } } },
    { parent: conversationId, requestBody: body },
  ]);
});

it('refuses duplicate citation ids and the published citation and source limits before sending', async () => {
  const source = { title: 'S', url: 'https://example.com' };
  const sources = (count: number) => Array.from({ length: count }, () => source);
  const citations = (count: number, each = 1) =>
    Array.from({ length: count }, (_, i) => ({ id: `c${i}`, citedSources: sources(each) }));
  const { chat, calls } = echo();
  await expect(
    handler(chat, {
      conversationId,
      messageText,
      inlineCitations: [...citations(1), ...citations(1)],
    }),
  ).rejects.toThrow('must be unique');
  await expect(
    handler(chat, { conversationId, messageText, inlineCitations: citations(21) }),
  ).rejects.toThrow('at most 20 citations');
  await expect(
    handler(chat, {
      conversationId,
      messageText,
      inlineCitations: citations(20, 2),
      footerCitedSources: sources(11),
    }),
  ).rejects.toThrow('at most 50 cited sources');
  expect(calls).toEqual([]);
  await handler(chat, {
    conversationId,
    messageText,
    inlineCitations: citations(20, 2),
    footerCitedSources: sources(10),
  });
  expect(calls).toHaveLength(1);
});

it('sends again when the same call is repeated, with no deduplication key', async () => {
  const { chat, calls } = echo();
  await handler(chat, { conversationId, messageText });
  await handler(chat, { conversationId, messageText });
  const send = { parent: conversationId, requestBody: { text: messageText, markupSyntax } };
  expect(calls).toEqual([send, send]);
});

it('propagates a Google failure after a single attempt', async () => {
  const { chat, calls } = stub(async () => {
    throw new Error('NOT_FOUND');
  });
  await expect(handler(chat, { conversationId, threadId, messageText })).rejects.toThrow(
    'NOT_FOUND',
  );
  expect(calls).toHaveLength(1);
});

it('validates the published input shapes and rejects unknown keys at every depth', () => {
  const source = { title: 'S', url: 'https://example.com' };
  const valid = { conversationId, messageText };
  const rejected = [
    { conversationId },
    { messageText },
    { ...valid, messageText: '' },
    { ...valid, requestId: 'x' },
    { ...valid, cards: ['card'] },
    { ...valid, inlineCitations: [{ id: 'has space', citedSources: [source] }] },
    { ...valid, inlineCitations: [{ id: 'x'.repeat(64), citedSources: [source] }] },
    { ...valid, inlineCitations: [{ id: 'a', citedSources: [] }] },
    { ...valid, inlineCitations: [{ id: 'a', citedSources: [source], extra: 1 }] },
    { ...valid, footerCitedSources: [{ url: source.url }] },
    { ...valid, footerCitedSources: [{ ...source, title: '' }] },
    { ...valid, footerCitedSources: [{ ...source, url: 'ftp://example.com' }] },
    { ...valid, footerCitedSources: [{ ...source, imageUrl: 'http://example.com/i.png' }] },
    { ...valid, footerCitedSources: [{ ...source, snippet: 'x'.repeat(1001) }] },
    { ...valid, footerCitedSources: [{ ...source, uri: source.url }] },
  ];
  for (const input of rejected) expect(schema.input.safeParse(input).success).toBe(false);
  const full = {
    ...valid,
    threadId,
    cards: [{ name: 'card', sections: [] }],
    inlineCitations: [{ id: 'a-B_1', citedSources: [source] }],
    footerCitedSources: [
      { ...source, snippet: 'x'.repeat(1000), imageUrl: 'https://example.com/i.png', footer: 'f' },
    ],
  };
  expect(schema.input.parse(full)).toEqual(full);
});
