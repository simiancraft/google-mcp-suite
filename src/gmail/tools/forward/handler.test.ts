import { expect, it } from 'bun:test';
import { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import type { gmail_v1 } from '@googleapis/gmail';
import { MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { forward } from './index.js';

const { schema, handler } = forward;
const input = { messageId: 'original', to: ['new@example.com'] };

async function send(args: unknown, parts: gmail_v1.Schema$MessagePart[] = []) {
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
          expect(params).toEqual({ userId: 'me', id: 'original', format: 'full' });
          return {
            data: {
              threadId: 'old',
              payload: {
                headers: [{ name: 'Subject', value: 'Agenda' }],
                parts: [
                  {
                    mimeType: 'text/plain',
                    body: { data: Buffer.from('original-marker').toString('base64url') },
                  },
                  ...parts,
                ],
              },
            },
          };
        },
        attachments: {
          get: async (params: unknown) => {
            expect(params).toEqual({ userId: 'me', messageId: 'original', id: 'file' });
            return { data: { data: '-_8' } };
          },
        },
        send: async (params: {
          userId: string;
          requestBody: object;
          media: { mimeType: string; body: Readable };
        }) => {
          expect(params).toEqual({
            userId: 'me',
            requestBody: {},
            media: { mimeType: 'message/rfc822', body: expect.any(Readable) },
          });
          raw = await text(params.media.body);
          return { data: { id: 'sent', threadId: 'new', labelIds: ['SENT'] } };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, schema.input.parse(args));
  expect(schema.output.parse(result)).toEqual({
    id: 'sent',
    threadId: 'new',
    originalMessageId: 'original',
    viewUrl: 'https://mail.google.com/mail/#all/sent',
  });
  return raw;
}

it('forwards without a comment or reply headers', async () => {
  const raw = await send(input);
  expect(raw).toContain('To: <new@example.com>');
  expect(raw).toContain('original-marker');
  expect(raw).not.toContain('comment-marker');
  expect(raw).not.toContain('In-Reply-To:');
  expect(raw).not.toContain('Signed');
});

it('prepends comments and signature and keeps new and original attachments', async () => {
  const raw = await send(
    {
      ...input,
      forwardText: 'comment-marker',
      htmlBody:
        '<b>rich-marker</b><img src="cid:att0"><img src="https://example.com"><img alt="missing">',
      includeSignature: true,
      attachments: [{ content: 'YWJj', inline: true, mimeType: 'image/png' }],
    },
    [
      {
        parts: [
          { filename: 'external.bin', body: { attachmentId: 'file' } },
          { filename: 'small.txt', mimeType: 'text/plain', body: { data: 'eHl6' } },
        ],
      },
    ],
  );
  expect(raw).toMatch(/comment-marker.*original-marker/s);
  expect(raw).toMatch(/rich-marker.*Signed.*original-marker/s);
  for (const marker of ['cid:att0', 'YWJj', 'external.bin', '+/8=', 'small.txt', 'eHl6'])
    expect(raw).toContain(marker);
  expect(raw).not.toContain('https://example.com');
  expect(raw).not.toContain('missing');
});

it('rejects missing recipients or unavailable or oversized attachments before sending', async () => {
  await expect(send({ messageId: 'original' })).rejects.toThrow('recipient');
  await expect(send(input, [{ filename: 'missing' }])).rejects.toThrow('Missing original');
  await expect(
    send({ ...input, attachments: [{ content: 'YQ==' }] }, [
      { filename: 'big', body: { attachmentId: 'file', size: MAX_DOWNLOAD_BYTES } },
    ]),
  ).rejects.toThrow('Combined attachment size');
});

it('omits the view URL when Gmail returns no sent ID', async () => {
  const gmail = {
    users: {
      getProfile: async () => ({ data: { emailAddress: 'me@example.com' } }),
      messages: {
        get: async () => ({
          data: { payload: { mimeType: 'text/plain', body: { data: 'YWJj' } } },
        }),
        send: async () => ({ data: {} }),
      },
    },
  } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, schema.input.parse({ messageId: 'original', cc: input.to }));
  expect(schema.output.parse(result)).toEqual({ id: '', originalMessageId: 'original' });
});
