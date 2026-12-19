import { afterAll, beforeAll, describe, expect, it, setSystemTime, spyOn } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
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

function fakeGmail(
  captured: {
    id?: string | undefined;
    bytes?: Buffer | undefined;
  },
  updatedSubject = 'New',
): gmail_v1.Gmail {
  return {
    users: {
      getProfile: async () => ({ data: { emailAddress: 'me@example.com' } }),
      drafts: {
        update: async (params: gmail_v1.Params$Resource$Users$Drafts$Update, options: unknown) => {
          expect(options).toEqual({ retry: false });
          captured.id = params.id ?? undefined;
          expect(params.userId).toBe('me');
          expect(params.media?.mimeType).toBe('message/rfc822');
          expect(params.requestBody?.message?.raw).toBeUndefined();
          captured.bytes = await buffer(params.media?.body);
          expect(params).toEqual({
            userId: 'me',
            id: 'D1',
            requestBody: { message: { threadId: 'T1' } },
            media: { mimeType: 'message/rfc822', body: params.media?.body },
          });
          return { data: { id: 'D1' } };
        },
        get: async (params: gmail_v1.Params$Resource$Users$Drafts$Get) => {
          expect(params).toEqual({
            userId: 'me',
            id: 'D1',
            format: 'full',
            ...(captured.id ? {} : { fields: 'message(threadId,payload/headers)' }),
          });
          const headers = captured.id
            ? [{ name: 'Subject', value: updatedSubject }]
            : [
                { name: 'Subject', value: 'Re: Original' },
                { name: 'in-reply-to', value: '<parent@example.com>' },
                { name: 'References', value: '<root@example.com> <parent@example.com>' },
              ];
          return {
            data: { id: 'D1', message: { id: 'M1', threadId: 'T1', payload: { headers } } },
          };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
}

describe('update_draft', () => {
  it('reads back a replaced body that Gmail stores behind attachmentId', async () => {
    const reads: unknown[] = [];
    let updated = false;
    const gmail = {
      users: {
        getProfile: async () => ({ data: { emailAddress: 'me@example.com' } }),
        drafts: {
          update: async () => {
            updated = true;
            return { data: { id: 'D1' } };
          },
          get: async () => ({
            data: {
              id: 'D1',
              message: {
                id: updated ? 'M2' : 'M1',
                payload: updated
                  ? { mimeType: 'text/plain', filename: '', body: { attachmentId: 'BODY' } }
                  : { headers: [] },
              },
            },
          }),
        },
        messages: {
          attachments: {
            get: async (params: unknown) => {
              reads.push(params);
              return { data: { data: Buffer.from('Large body').toString('base64url') } };
            },
          },
        },
      },
    } as unknown as gmail_v1.Gmail;
    const result = await handler(gmail, { draftId: 'D1', to: ['x@example.com'], body: 'Large' });
    expect(reads).toEqual([{ userId: 'me', messageId: 'M2', id: 'BODY' }]);
    expect(schema.output.parse(result)).toMatchObject({
      id: 'D1',
      messageId: 'M2',
      plaintextBody: 'Large body',
    });
  });

  it('replaces the draft content and projects it', async () => {
    const captured: { id?: string | undefined; bytes?: Buffer | undefined } = {};
    const result = await handler(fakeGmail(captured), {
      draftId: 'D1',
      to: ['x@example.com'],
      subject: 'New',
    });
    expect(captured.id).toBe('D1');
    expect(captured.bytes?.toString('utf8')).toContain('x@example.com');
    expect(captured.bytes?.toString('utf8')).toContain(
      `Subject: =?utf-8?B?${Buffer.from('New').toString('base64')}?=`,
    );
    expect(result).toMatchObject({ id: 'D1', messageId: 'M1', subject: 'New' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('keeps the thread, subject, and full reply chain on a body edit', async () => {
    const captured: { bytes?: Buffer | undefined } = {};
    const result = await handler(fakeGmail(captured, 'Re: Original'), {
      draftId: 'D1',
      to: ['x@example.com'],
      body: 'Revised',
    });
    const mime = captured.bytes?.toString('utf8');
    expect(mime).toContain(
      `Subject: =?utf-8?B?${Buffer.from('Re: Original').toString('base64')}?=`,
    );
    expect(mime).toContain('In-Reply-To: <parent@example.com>');
    expect(mime).toContain('References: <root@example.com> <parent@example.com>');
    expect(schema.output.parse(result).threadId).toBe('T1');
  });

  it('reads attachments from disk into the MIME media', async () => {
    const dir = join(
      tmpdir(),
      `update-attach-${process.pid}-${Math.random().toString(36).slice(2)}`,
    );
    await mkdir(dir, { recursive: true });
    const path = join(dir, 'photo.png');
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    await writeFile(path, bytes);

    const captured: { id?: string | undefined; bytes?: Buffer | undefined } = {};
    await handler(fakeGmail(captured), {
      draftId: 'D1',
      to: ['x@example.com'],
      body: 'see attached',
      attachments: [{ path }],
    });

    const decoded = captured.bytes?.toString('utf8');
    expect(decoded).toContain('Content-Type: multipart/mixed');
    expect(decoded).toContain('Content-Disposition: attachment; filename="photo.png"');
    expect(decoded).toContain('Content-Type: image/png; name="photo.png"');
    expect(decoded).toContain(bytes.toString('base64'));
  });

  it('rejects oversize MIME before calling the compose endpoint', async () => {
    const captured: { bytes?: Buffer | undefined } = {};
    await expect(
      handler(fakeGmail(captured), {
        draftId: 'D1',
        to: ['x@example.com'],
        htmlBody: 'a'.repeat(35 * 1024 * 1024),
      }),
    ).rejects.toThrow(
      /The encoded message is \d+ bytes; this server caps compose uploads at 36700160 bytes/,
    );
    expect(captured.bytes).toBeUndefined();
  });
});

describe('update_draft through the real Gmail client', () => {
  const args = { draftId: 'D1', to: ['x@example.com'], subject: 'New', body: 'Hello' };

  /**
   * The handler driven through @googleapis/gmail against a loopback stub whose
   * first PUT answers 503 when `failFirstUpload` is set; any later PUT, the
   * profile, and the draft read answer 200.
   */
  async function run(failFirstUpload: boolean) {
    const stub = await stubServer((request, requests) => {
      if (request.method !== 'PUT') {
        return request.path.endsWith('/profile')
          ? { status: 200, body: { emailAddress: 'me@example.com' } }
          : { status: 200, body: { id: 'D1', message: { id: 'M1' } } };
      }
      const first = requests.filter((r) => r.method === 'PUT').length === 1;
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
      return { ...(await outcome), puts: stub.requests.filter((r) => r.method === 'PUT') };
    } finally {
      await stub.close();
    }
  }

  /** The multipart/related body the client should send for `args`. */
  function expectedUpload(put: StubRequest): string {
    const boundary = put.headers['content-type']?.match(/boundary=(.+)$/)?.[1];
    const message = buildMessageBytes({ from: 'me@example.com', ...args }).toString('utf8');
    return (
      `--${boundary}\r\ncontent-type: application/json\r\n\r\n{"message":{}}\r\n` +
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

  it('uploads the message as multipart media with the draft metadata', async () => {
    await withFixedMessage(async () => {
      const { result, puts } = await run(false);
      expect(result).toMatchObject({ id: 'D1' });
      expect(puts).toHaveLength(1);
      const [put] = puts as [StubRequest];
      expect(put.path).toBe('/upload/gmail/v1/users/me/drafts/D1?uploadType=multipart');
      expect(put.headers['authorization']).toBe('Bearer stub-token');
      expect(put.headers['content-type']).toStartWith('multipart/related; boundary=');
      expect(put.body.toString('utf8')).toBe(expectedUpload(put));
    });
  });

  it('surfaces a 503 rather than resending the consumed body', async () => {
    await withFixedMessage(async () => {
      const { error, puts } = await run(true);
      expect(String(error)).toContain('Backend Error');
      expect(puts).toHaveLength(1);
      const [put] = puts as [StubRequest];
      expect(put.body.toString('utf8')).toBe(expectedUpload(put));
    });
  });
});
