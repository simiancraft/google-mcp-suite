import { expect, it } from 'bun:test';
import { text } from 'node:stream/consumers';
import type { gmail_v1 } from '@googleapis/gmail';
import { reply } from './index.js';

const { schema, handler } = reply;
const input = { messageId: 'original', body: 'Thanks!' };
const headers = {
  'Message-Id': '<original@example.com>',
  Subject: 'Hello',
  From: '"Doe, Jane" <jane@example.com>',
  To: 'Me <ME@example.com>, other@example.com',
  Cc: 'Other@example.com, copy@example.com',
};

it('requires an original and content and accepts only plain recipient addresses', () => {
  expect(schema.input.parse(input)).toEqual({ ...input, replyAll: false, includeSignature: false });
  for (const invalid of [
    { messageId: 'original' },
    { ...input, messageId: ' ' },
    { ...input, to: [headers.From] },
    { ...input, subject: 'different' },
    { ...input, attachments: [{ content: 'invalid' }] },
  ]) {
    expect(schema.input.safeParse(invalid).success).toBe(false);
  }
});

async function send(args: unknown, original: Record<string, string> = headers) {
  let raw = '';
  const gmail = {
    users: {
      getProfile: async (params: unknown) => {
        expect(params).toEqual({ userId: 'me' });
        return { data: { emailAddress: 'me@example.com' } };
      },
      settings: {
        sendAs: {
          get: async (params: unknown) => {
            expect(params).toEqual({ userId: 'me', sendAsEmail: 'me@example.com' });
            return { data: { signature: '<b>Signed</b>' } };
          },
        },
      },
      messages: {
        get: async (params: unknown) => {
          expect(params).toEqual({
            userId: 'me',
            id: 'original',
            format: 'metadata',
            metadataHeaders: [
              'Message-ID',
              'References',
              'Subject',
              'Reply-To',
              'From',
              'To',
              'Cc',
            ],
          });
          return {
            data: {
              threadId: 'thread',
              payload: {
                headers: Object.entries(original).map(([name, value]) => ({ name, value })),
              },
            },
          };
        },
        send: async (params: gmail_v1.Params$Resource$Users$Messages$Send) => {
          expect(params).toEqual({
            userId: 'me',
            requestBody: { threadId: 'thread' },
            media: { mimeType: 'message/rfc822', body: params.media?.body },
          });
          raw = await text(params.media?.body);
          return { data: { id: 'sent', threadId: 'thread', labelIds: ['SENT'] } };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, schema.input.parse(args));
  expect(schema.output.parse(result)).toEqual({
    id: 'sent',
    threadId: 'thread',
    viewUrl: 'https://mail.google.com/mail/#all/sent',
  });
  return raw;
}

it('threads a plain reply to the sender alone using the RFC message ID', async () => {
  const raw = await send(input);
  expect(raw).toContain('jane@example.com');
  expect(raw).not.toContain('other@example.com');
  expect(raw).not.toContain('copy@example.com');
  expect(raw).toContain('Subject: =?utf-8?B?SGVsbG8=?=');
  expect(raw).toContain('In-Reply-To: <original@example.com>');
  expect(raw).toContain('References: <original@example.com>');
  expect(raw).toContain('Thanks!');
});

it('honors Reply-To, extends References, and excludes self and duplicate recipients on reply-all', async () => {
  const raw = await send(
    { ...input, replyAll: true },
    {
      ...headers,
      'Reply-To': 'reply@example.com',
      References: '<root@example.com>',
    },
  );
  expect(raw).toContain('References: <root@example.com> <original@example.com>');
  expect(raw).toContain('reply@example.com');
  expect(raw).not.toContain('jane@example.com');
  expect(raw).not.toContain('ME@example.com');
  expect(raw.match(/other@example.com/gi)).toHaveLength(1);
  expect(raw).toContain('copy@example.com');
});

it('overrides recipients and supports HTML alone with inline attachments and a signature', async () => {
  const raw = await send({
    messageId: 'original',
    replyAll: true,
    to: ['new@example.com'],
    cc: [],
    bcc: ['private@example.com'],
    htmlBody: '<img src="cid:att0">',
    includeSignature: true,
    attachments: [{ inline: true, mimeType: 'image/png', content: 'YQ==' }],
  });
  expect(raw).toContain('new@example.com');
  expect(raw).toContain('private@example.com');
  expect(raw).not.toMatch(/(jane|other|copy)@example.com/i);
  expect(raw).toContain('Content-ID: <att0>');
  expect(raw).toContain('cid:att0');
  expect(raw).toContain('<b>Signed</b>');
});

it('refuses to send without threading information or recipients', async () => {
  await expect(send(input, {})).rejects.toThrow('Message-ID');
  await expect(send({ ...input, to: [] })).rejects.toThrow('No recipients');
});

it('omits the account from default reply-all recipients on a sent message', async () => {
  const raw = await send({ ...input, replyAll: true }, { ...headers, From: 'me@example.com' });
  expect(raw).toContain('To: <other@example.com>');
  expect(raw).toContain('Cc: <copy@example.com>');
});
