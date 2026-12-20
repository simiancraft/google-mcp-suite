import { afterAll, beforeAll, describe, expect, it, setSystemTime, spyOn } from 'bun:test';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
// The real client from its own file: services.probe.test.ts replaces the package root with
// mock.module for the whole test process, so a root import gets the mock in some file orders.
import { gmail_v1 } from '@googleapis/gmail/build/v1.js';
import { OAuth2Client } from 'google-auth-library';
import { fakeCredentials } from '../../../lib/testing/fake-credentials.js';
import { type StubRequest, stubServer } from '../../../lib/testing/stub-server.js';
import { buildMessageBytes } from '../../lib/message.js';
import { handler } from './handler.js';

// Attachment paths are checked against the config directory; point it at a
// throwaway one so the check never stats a real ~/.google-mcp.
let restoreCredentials: () => void;
beforeAll(() => {
  restoreCredentials = fakeCredentials('me');
});
afterAll(() => restoreCredentials());

import { schema } from './schema.js';

function fakeGmail(captured: { bytes?: Buffer | undefined }): gmail_v1.Gmail {
  return {
    users: {
      getProfile: async () => ({ data: { emailAddress: 'me@example.com' } }),
      drafts: {
        create: async (params: gmail_v1.Params$Resource$Users$Drafts$Create) => {
          expect(params.userId).toBe('me');
          expect(params.media?.mimeType).toBe('message/rfc822');
          expect(params.requestBody?.message?.raw).toBeUndefined();
          captured.bytes = await buffer(params.media?.body);
          expect(params).toEqual({
            userId: 'me',
            requestBody: { message: {} },
            media: { mimeType: 'message/rfc822', body: params.media?.body },
          });
          return { data: { id: 'D1', message: { id: 'M1', threadId: 'T1', snippet: 'Hi there' } } };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
}

describe('create_draft', () => {
  it('builds a MIME media, creates the draft, and projects it', async () => {
    const captured: { bytes?: Buffer | undefined } = {};
    const result = await handler(fakeGmail(captured), {
      to: ['x@example.com'],
      subject: 'Hello',
      body: 'Hi there',
    });

    expect(captured.bytes).toBeTruthy();
    const decoded = captured.bytes?.toString('utf8');
    expect(decoded).toContain('x@example.com');
    expect(decoded).toContain('Hi there');

    expect(result).toStrictEqual({
      id: 'D1',
      threadId: 'T1',
      viewUrl: 'https://mail.google.com/mail/#drafts/T1',
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('reads attachments from disk into the MIME media', async () => {
    const dir = join(
      tmpdir(),
      `draft-attach-${process.pid}-${Math.random().toString(36).slice(2)}`,
    );
    await mkdir(dir, { recursive: true });
    try {
      const path = join(dir, 'packet.pdf');
      const bytes = Buffer.from('pdf bytes');
      await writeFile(path, bytes);

      const captured: { bytes?: Buffer | undefined } = {};
      await handler(fakeGmail(captured), {
        to: ['x@example.com'],
        body: 'see attached',
        htmlBody: '<img src="cid:att1">',
        attachments: [
          { path },
          { filename: 'dot.png', mimeType: 'image/png', content: 'YWJj', inline: true },
        ],
      });

      const decoded = captured.bytes?.toString('utf8');
      expect(decoded).toContain('Content-Type: multipart/mixed');
      expect(decoded).toContain('Content-Disposition: attachment; filename="packet.pdf"');
      expect(decoded).toContain('Content-Type: application/pdf; name="packet.pdf"');
      expect(decoded).toContain(bytes.toString('base64'));
      expect(decoded).toContain('Content-Type: multipart/related');
      expect(decoded).toContain('Content-Type: multipart/alternative');
      expect(decoded).toContain('see attached');
      expect(decoded).toContain('cid:att1');
      expect(decoded).toContain('Content-ID: <att1>');
      expect(decoded).toContain('Content-Disposition: inline; filename="dot.png"');
      expect(decoded).toContain('YWJj');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('appends the configured HTML signature to supplied or derived HTML only on request', async () => {
    for (const htmlBody of [undefined, '<p>Custom</p>']) {
      const captured: { bytes?: Buffer } = {};
      const gmail = fakeGmail(captured);
      let calls = 0;
      Object.assign(gmail.users, {
        settings: {
          sendAs: {
            get: async (params: unknown) => {
              calls++;
              expect(params).toEqual({ userId: 'me', sendAsEmail: 'me@example.com' });
              return { data: { signature: '<b>Jane</b>' } };
            },
          },
        },
      });
      const args = schema.input.parse({
        to: ['x@example.com'],
        body: 'A & B',
        htmlBody,
        includeSignature: true,
        attachments: [{ content: 'YQ==' }],
      });
      schema.output.parse(await handler(gmail, args));
      expect(calls).toBe(1);
      const mime = captured.bytes?.toString();
      expect(mime).toContain(`${htmlBody ?? '<div>A &amp; B</div>'}<br><b>Jane</b>`);
      expect(mime).toContain('Content-Disposition: attachment; filename="attachment"');
      expect(mime).toContain('Content-Type: application/octet-stream');
    }
  });

  it('keeps inline images and both bodies when Gmail has no signature', async () => {
    const captured: { bytes?: Buffer } = {};
    const gmail = fakeGmail(captured);
    Object.assign(gmail.users, {
      settings: { sendAs: { get: async () => ({ data: {} }) } },
    });
    const args = schema.input.parse({
      to: ['x@example.com'],
      body: 'Plain',
      htmlBody: '<p>Custom</p><img src="cid:att0">',
      includeSignature: true,
      attachments: [{ mimeType: 'image/png', content: 'YQ==', inline: true }],
    });
    schema.output.parse(await handler(gmail, args));
    const mime = captured.bytes?.toString();
    expect(mime).toContain('Plain');
    expect(mime).toContain('<p>Custom</p><img src=3D"cid:att0">\r\n');
    expect(mime).toContain('Content-ID: <att0>');
  });

  it('rejects malformed, ambiguous, and header-unsafe attachments', () => {
    for (const entry of [
      { content: 'bad!' },
      { content: 'YQ==', path: '/file' },
      { content: 'YQ==', filename: 'x\r\nBcc: y' },
      { content: 'YQ==', mimeType: 'invalid' },
    ]) {
      expect(schema.input.safeParse({ to: ['x@example.com'], attachments: [entry] }).success).toBe(
        false,
      );
    }
  });

  it('threads a reply: fetches the original for thread + In-Reply-To', async () => {
    const captured: { bytes?: Buffer | undefined; threadId?: string | undefined } = {};
    const gmail = {
      users: {
        getProfile: async () => ({ data: { emailAddress: 'me@example.com' } }),
        messages: {
          get: async () => ({
            data: {
              threadId: 'T9',
              payload: { headers: [{ name: 'Message-ID', value: '<orig@x>' }] },
            },
          }),
        },
        drafts: {
          create: async (params: gmail_v1.Params$Resource$Users$Drafts$Create) => {
            expect(params.userId).toBe('me');
            expect(params.media?.mimeType).toBe('message/rfc822');
            expect(params.requestBody?.message?.raw).toBeUndefined();
            captured.bytes = await buffer(params.media?.body);
            expect(params).toEqual({
              userId: 'me',
              requestBody: { message: { threadId: 'T9' } },
              media: { mimeType: 'message/rfc822', body: params.media?.body },
            });
            captured.threadId = params.requestBody?.message?.threadId ?? undefined;
            return { data: { id: 'D2' } };
          },
          get: async (params: unknown) => {
            expect(params).toEqual({ userId: 'me', id: 'D2', format: 'metadata' });
            return { data: { id: 'D2', message: { threadId: 'T9' } } };
          },
        },
      },
    } as unknown as gmail_v1.Gmail;

    const result = await handler(gmail, { to: ['x@example.com'], replyToMessageId: 'M1' });
    expect(result.viewUrl).toBe('https://mail.google.com/mail/#drafts/T9');
    expect(captured.threadId).toBe('T9');
    expect(captured.bytes?.toString('utf8')).toContain('In-Reply-To: <orig@x>');
  });

  it('rejects oversize MIME before calling the compose endpoint', async () => {
    const captured: { bytes?: Buffer | undefined } = {};
    await expect(
      handler(fakeGmail(captured), {
        to: ['x@example.com'],
        htmlBody: 'a'.repeat(35 * 1024 * 1024),
      }),
    ).rejects.toThrow(
      /The encoded message is \d+ bytes; this server caps compose uploads at 36700160 bytes/,
    );
    expect(captured.bytes).toBeUndefined();
  });
});

describe('create_draft through the real Gmail client', () => {
  const args = { to: ['x@example.com'], subject: 'Re', body: 'Hello', replyToMessageId: 'M0' };

  /**
   * The handler driven through @googleapis/gmail against a loopback stub whose
   * first POST answers 503 when `failFirstUpload` is set; any later POST and
   * every read answer 200.
   */
  async function run(failFirstUpload: boolean) {
    const stub = await stubServer((request, requests) => {
      if (request.method !== 'POST') {
        if (request.path.endsWith('/profile')) {
          return { status: 200, body: { emailAddress: 'me@example.com' } };
        }
        if (request.path.includes('/messages/M0')) {
          const headers = [{ name: 'Message-ID', value: '<orig@x>' }];
          return { status: 200, body: { id: 'M0', threadId: 'T1', payload: { headers } } };
        }
        return { status: 200, body: { id: 'D1', message: { id: 'M1' } } };
      }
      const first = requests.filter((r) => r.method === 'POST').length === 1;
      return failFirstUpload && first
        ? { status: 503, body: { error: { code: 503, message: 'Backend Error' } } }
        : { status: 200, body: { id: 'D1' } };
    });
    const auth = new OAuth2Client();
    auth.setCredentials({ access_token: 'stub-token' });
    const gmail = new gmail_v1.Gmail({ auth, fetchImplementation: stub.fetchImplementation });
    const outcome = handler(gmail, args).then(
      (result) => ({ result, error: undefined }),
      (error: unknown) => ({ result: undefined, error }),
    );
    try {
      return { ...(await outcome), posts: stub.requests.filter((r) => r.method === 'POST') };
    } finally {
      await stub.close();
    }
  }

  /** The multipart/related body the client should send for `args`. */
  function expectedUpload(post: StubRequest): string {
    const boundary = post.headers['content-type']?.match(/boundary=(.+)$/)?.[1];
    const message = buildMessageBytes({
      from: 'me@example.com',
      to: args.to,
      subject: args.subject,
      body: args.body,
      inReplyTo: '<orig@x>',
    }).toString('utf8');
    return (
      `--${boundary}\r\ncontent-type: application/json\r\n\r\n{"message":{"threadId":"T1"}}\r\n` +
      `--${boundary}\r\ncontent-type: message/rfc822\r\n\r\n${message}\r\n--${boundary}--`
    );
  }

  /** Fix the builder's random boundaries and Date header, so bytes compare exactly. */
  async function withFixedMessage<T>(body: () => Promise<T>): Promise<T> {
    const random = spyOn(Math, 'random').mockReturnValue(0.5);
    setSystemTime(new Date('2026-12-17T12:00:00Z'));
    try {
      return await body();
    } finally {
      random.mockRestore();
      setSystemTime();
    }
  }

  it('uploads the message as multipart media with the thread metadata', async () => {
    await withFixedMessage(async () => {
      const { result, posts } = await run(false);
      expect(result).toMatchObject({ id: 'D1' });
      expect(posts).toHaveLength(1);
      const [post] = posts as [StubRequest];
      expect(post.path).toBe('/upload/gmail/v1/users/me/drafts?uploadType=multipart');
      expect(post.headers['authorization']).toBe('Bearer stub-token');
      expect(post.headers['content-type']).toStartWith('multipart/related; boundary=');
      expect(post.body.toString('utf8')).toBe(expectedUpload(post));
    });
  });

  it('surfaces a 503 without sending the message again', async () => {
    await withFixedMessage(async () => {
      const { error, posts } = await run(true);
      expect(String(error)).toContain('Backend Error');
      expect(posts).toHaveLength(1);
      const [post] = posts as [StubRequest];
      expect(post.body.toString('utf8')).toBe(expectedUpload(post));
    });
  });
});
