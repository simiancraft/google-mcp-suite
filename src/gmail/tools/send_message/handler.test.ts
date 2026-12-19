import { expect, it } from 'bun:test';
import { text } from 'node:stream/consumers';
import type { gmail_v1 } from '@googleapis/gmail';
import { z } from 'zod';
import { send_message } from './index.js';

const { schema, handler } = send_message;
const compose = { to: ['you@example.com'], subject: 'Hello', body: 'A & B' };
const data = { id: 'M', threadId: 'T', labelIds: ['SENT'], snippet: 'ignored' };
const sent = { id: 'M', threadId: 'T', viewUrl: 'https://mail.google.com/mail/#all/M' };

it('matches the send_message reference, hints, and defaults', () => {
  expect(send_message.source).toBe(
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/send_message',
  );
  expect(send_message.annotations).toEqual({
    destructiveHint: false,
    readOnlyHint: false,
    idempotentHint: false,
    openWorldHint: true,
  });
  const input = z.toJSONSchema(schema.input, { io: 'input' });
  expect(Object.keys(input.properties ?? {})).toEqual([
    'to',
    'cc',
    'bcc',
    'subject',
    'body',
    'htmlBody',
    'attachments',
    'includeSignature',
    'draftId',
    'replyToMessageId',
    'replyThreadId',
  ]);
  expect(schema.input.parse({ ...compose, attachments: [{ content: 'YQ==' }] })).toEqual({
    ...compose,
    includeSignature: false,
    attachments: [{ content: 'YQ==', inline: false, mimeType: 'application/octet-stream' }],
  });
  expect(Object.keys(schema.output.shape).sort()).toEqual(
    [
      'id',
      'snippet',
      'subject',
      'sender',
      'toRecipients',
      'ccRecipients',
      'date',
      'plaintextBody',
      'attachmentIds',
      'htmlBody',
      'bccRecipients',
      'attachments',
      'labelIds',
      'raw',
      'threadId',
      'historyId',
      'internalDate',
      'sizeEstimate',
      'viewUrl',
      'addressDisplayNames',
      'originalMessageId',
    ].sort(),
  );
});

it('sends a draft unchanged, ignoring compose fields and signature', async () => {
  const gmail = {
    users: {
      drafts: {
        send: async (params: unknown) => {
          expect(params).toEqual({ userId: 'me', requestBody: { id: 'D' } });
          return { data };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
  for (const args of [
    { draftId: 'D' },
    { ...compose, draftId: 'D', includeSignature: true, htmlBody: 'ignored' },
  ]) {
    const result = await handler(gmail, schema.input.parse(args));
    expect(schema.output.parse(result)).toEqual({ ...sent, labelIds: ['SENT'] });
  }
});

async function send(extra: object, requestBody: object, signature = false, reply = false) {
  let raw = '';
  const calls: string[] = [];
  const gmail = {
    users: {
      getProfile: async (params: unknown) => {
        expect(params).toEqual({ userId: 'me' });
        return { data: { emailAddress: 'me@example.com' } };
      },
      settings: {
        sendAs: {
          get: async (params: unknown) => {
            calls.push('signature');
            expect(params).toEqual({ userId: 'me', sendAsEmail: 'me@example.com' });
            return { data: { signature: '<b>Signed</b>' } };
          },
        },
      },
      messages: {
        get: async (params: unknown) => {
          calls.push('reply');
          expect(params).toEqual({
            userId: 'me',
            id: 'old',
            format: 'metadata',
            metadataHeaders: ['Message-ID'],
          });
          return {
            data: {
              threadId: 'T',
              payload: { headers: [{ name: 'Message-ID', value: '<old@example.com>' }] },
            },
          };
        },
        send: async (params: gmail_v1.Params$Resource$Users$Messages$Send) => {
          expect(params).toEqual({
            userId: 'me',
            requestBody,
            media: { mimeType: 'message/rfc822', body: params.media?.body },
          });
          raw = await text(params.media?.body);
          return { data };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, schema.input.parse({ ...compose, ...extra }));
  expect(calls).toEqual([...(reply ? ['reply'] : []), ...(signature ? ['signature'] : [])]);
  expect(schema.output.parse(result)).toEqual(sent);
  return raw;
}

it('composes with regular and inline files, keeping only matching images', async () => {
  const raw = await send(
    {
      cc: ['cc@example.com'],
      bcc: ['bcc@example.com'],
      includeSignature: false,
      htmlBody:
        '<img src="cid:att1"><img src="cid:att0"><img src="https://example.com"><img alt="no source">',
      attachments: [
        { filename: 'inline.txt', content: 'YQ==' },
        { filename: 'x.png', mimeType: 'image/png', inline: true, content: 'Yg==' },
      ],
    },
    {},
  );
  for (const value of [
    'you@example.com',
    'cc@example.com',
    'bcc@example.com',
    'SGVsbG8=',
    'A & B',
    'cid:att1',
    'inline; filename="x.png"',
    'application/octet-stream',
  ]) {
    expect(raw).toContain(value);
  }
  expect(raw.match(/Content-ID: <att1>/g)).toHaveLength(1);
  expect(raw.match(/^YQ==$/gm)).toHaveLength(1);
  expect(raw.match(/^Yg==$/gm)).toHaveLength(1);
  expect(raw).not.toContain('cid:att0');
  expect(raw).not.toContain('https://example.com');
  expect(raw).not.toContain('no source');
  expect(raw).not.toContain('Signed');
});

for (const filename of [undefined, '', 'attachment', 'x.png']) {
  it(`emits one inline PNG with filename ${filename ?? 'omitted'}`, async () => {
    const raw = await send(
      {
        htmlBody: '<img src="cid:att0">',
        attachments: [{ filename, mimeType: 'image/png', inline: true, content: 'Yg==' }],
      },
      {},
    );
    expect(raw).toContain('cid:att0');
    expect(raw).toContain(`inline; filename="${filename || 'attachment'}"`);
    expect(raw.match(/Content-ID: <att0>/g)).toHaveLength(1);
    expect(raw.match(/^Yg==$/gm)).toHaveLength(1);
  });
}

it('ignores a fake inline src inside alt when filtering external images', async () => {
  const raw = await send(
    {
      htmlBody: `<img alt='example src="cid:att0" here' src="https://example.com/pixel">`,
      attachments: [{ filename: 'x.png', mimeType: 'image/png', inline: true, content: 'Yg==' }],
    },
    {},
  );
  expect(raw).toContain('Content-ID: <att0>');
  expect(raw).not.toContain('<img');
});

it('sends a thread reply with send-only access by default', async () => {
  const gmail = {
    users: {
      messages: {
        send: async (params: gmail_v1.Params$Resource$Users$Messages$Send) => {
          expect(params).toEqual({
            userId: 'me',
            requestBody: { threadId: 'T' },
            media: { mimeType: 'message/rfc822', body: params.media?.body },
          });
          const raw = await text(params.media?.body);
          expect(raw).toContain('you@example.com');
          expect(raw).not.toMatch(/^(From|Message-ID):/im);
          return { data };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, schema.input.parse({ ...compose, replyThreadId: 'T' }));
  expect(schema.output.parse(result)).toEqual(sent);
});

it('uses the supplied thread without reading messages and appends the web signature', async () => {
  const raw = await send({ replyThreadId: 'T', includeSignature: true }, { threadId: 'T' }, true);
  expect(raw).toContain('A &amp; B</div><br><b>Signed</b>');
  expect(raw).not.toContain('In-Reply-To:');
});

it('resolves a message reply and preserves its reply headers', async () => {
  const raw = await send({ replyToMessageId: 'old' }, { threadId: 'T' }, false, true);
  expect(raw).toContain('In-Reply-To: <old@example.com>');
  expect(raw).toContain('References: <old@example.com>');
});

it('rejects invalid sends before delivery', async () => {
  for (const args of [
    {},
    { to: [] },
    { to: ['Name <you@example.com>'] },
    { draftId: 'D', replyThreadId: 'T' },
    { draftId: 'D', attachments: [{ content: 'YQ==' }] },
    { ...compose, replyThreadId: 'T', replyToMessageId: 'M' },
    { ...compose, attachments: [{ content: '!' }] },
    { ...compose, attachments: [{ path: '/file' }] },
  ]) {
    expect(schema.input.safeParse(args).success).toBe(false);
  }
  const file = { content: 'AAAA'.repeat(1024 * 1024), inline: false, mimeType: 'text/plain' };
  await expect(
    handler({} as gmail_v1.Gmail, {
      ...compose,
      includeSignature: false,
      attachments: Array(9).fill(file),
    }),
  ).rejects.toThrow('25 MiB');
});

it('omits the view URL and labels for a sparse draft response', async () => {
  const gmail = {
    users: { drafts: { send: async () => ({ data: {} }) } },
  } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, schema.input.parse({ draftId: 'D' }));
  expect(schema.output.parse(result)).toStrictEqual({ id: '' });
});
