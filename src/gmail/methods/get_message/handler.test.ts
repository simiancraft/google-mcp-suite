import { describe, expect, it } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { handler } from './handler.js';
import { schema } from './schema.js';

const b64 = (s: string) => Buffer.from(s).toString('base64url');

function fakeGmail(): gmail_v1.Gmail {
  return {
    users: {
      messages: {
        get: async () => ({
          data: {
            id: 'M1',
            snippet: 'hi',
            payload: {
              mimeType: 'multipart/alternative',
              headers: [{ name: 'Subject', value: 'Hello' }],
              parts: [
                { mimeType: 'text/plain', body: { data: b64('Plain body') } },
                { mimeType: 'text/html', body: { data: b64('<p>HTML body</p>') } },
              ],
            },
          },
        }),
      },
    },
  } as unknown as gmail_v1.Gmail;
}

describe('get_message', () => {
  it('extracts both the plain-text and HTML bodies', async () => {
    const result = await handler(fakeGmail(), { messageId: 'M1' });
    expect(result).toMatchObject({
      id: 'M1',
      subject: 'Hello',
      plaintextBody: 'Plain body',
      htmlBody: '<p>HTML body</p>',
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('reads a body Gmail stores behind attachmentId and does not list it as an attachment', async () => {
    const reads: unknown[] = [];
    const gmail = {
      users: {
        messages: {
          get: async (params: unknown) => {
            expect(params).toEqual({ userId: 'me', id: 'M1', format: 'full' });
            return {
              data: {
                id: 'M1',
                payload: {
                  mimeType: 'multipart/mixed',
                  parts: [
                    { mimeType: 'text/plain', body: { data: b64('Plain body') } },
                    { mimeType: 'text/html', filename: '', body: { attachmentId: 'BODY' } },
                    { mimeType: 'image/png', filename: 'a.png', body: { attachmentId: 'FILE' } },
                  ],
                },
              },
            };
          },
          attachments: {
            get: async (params: unknown) => {
              reads.push(params);
              return { data: { data: b64('<p>Large HTML body</p>') } };
            },
          },
        },
      },
    } as unknown as gmail_v1.Gmail;
    const result = schema.output.parse(await handler(gmail, { messageId: 'M1' }));
    expect(reads).toEqual([{ userId: 'me', messageId: 'M1', id: 'BODY' }]);
    expect(result.plaintextBody).toBe('Plain body');
    expect(result.htmlBody).toBe('<p>Large HTML body</p>');
    expect(result.attachments).toEqual([{ id: 'FILE', filename: 'a.png', mimeType: 'image/png' }]);
    expect(result.attachmentIds).toEqual(['FILE']);
  });

  it('returns the stored body, not a text file with inline data that precedes it', async () => {
    const reads: unknown[] = [];
    const gmail = {
      users: {
        messages: {
          get: async () => ({
            data: {
              id: 'M1',
              payload: {
                mimeType: 'multipart/mixed',
                parts: [
                  { mimeType: 'text/plain', filename: 'notes.txt', body: { data: b64('FILE') } },
                  { mimeType: 'text/plain', filename: '', body: { attachmentId: 'BODY' } },
                ],
              },
            },
          }),
          attachments: {
            get: async (params: unknown) => {
              reads.push(params);
              return { data: { data: b64('REAL BODY') } };
            },
          },
        },
      },
    } as unknown as gmail_v1.Gmail;
    const result = schema.output.parse(await handler(gmail, { messageId: 'M1' }));
    expect(reads).toEqual([{ userId: 'me', messageId: 'M1', id: 'BODY' }]);
    expect(result.plaintextBody).toBe('REAL BODY');
    expect(result.attachments).toEqual([{ filename: 'notes.txt', mimeType: 'text/plain' }]);
    expect(result.attachmentIds).toBeUndefined();
  });

  it('returns the stored body, not text with an attachment disposition that precedes it', async () => {
    // Observed live on 2026-12-19: Gmail leaves the disposed part in place with
    // no attachmentId, and stores the large body that follows it.
    const reads: unknown[] = [];
    const gmail = {
      users: {
        messages: {
          get: async () => ({
            data: {
              id: 'M1',
              payload: {
                mimeType: 'multipart/mixed',
                filename: '',
                parts: [
                  {
                    partId: '0',
                    mimeType: 'text/plain',
                    filename: '',
                    headers: [{ name: 'Content-Disposition', value: 'attachment' }],
                    body: { size: 4, data: b64('FILE') },
                  },
                  {
                    partId: '1',
                    mimeType: 'text/plain',
                    filename: '',
                    body: { attachmentId: 'BODY', size: 1_060_393 },
                  },
                ],
              },
            },
          }),
          attachments: {
            get: async (params: unknown) => {
              reads.push(params);
              return { data: { data: b64('REAL BODY') } };
            },
          },
        },
      },
    } as unknown as gmail_v1.Gmail;
    const result = schema.output.parse(await handler(gmail, { messageId: 'M1' }));
    expect(reads).toEqual([{ userId: 'me', messageId: 'M1', id: 'BODY' }]);
    expect(result.plaintextBody).toBe('REAL BODY');
    expect(result.htmlBody).toBeUndefined();
    expect(result.attachments).toBeUndefined();
    expect(result.attachmentIds).toBeUndefined();
  });

  it('returns the stored body inside a part with that disposition, not a sibling that carries it itself', async () => {
    // Both children inherit the disposition of the part around them. Only the
    // first carries one of its own, so the stored sibling is that part's body.
    const disposition = [{ name: 'Content-Disposition', value: 'attachment' }];
    const reads: unknown[] = [];
    const gmail = {
      users: {
        messages: {
          get: async () => ({
            data: {
              id: 'M1',
              payload: {
                mimeType: 'multipart/mixed',
                filename: '',
                parts: [
                  {
                    partId: '0',
                    mimeType: 'multipart/mixed',
                    filename: '',
                    headers: disposition,
                    body: { size: 0 },
                    parts: [
                      {
                        partId: '0.0',
                        mimeType: 'text/plain',
                        filename: '',
                        headers: disposition,
                        body: { size: 5, data: b64('INNER') },
                      },
                      {
                        partId: '0.1',
                        mimeType: 'text/plain',
                        filename: '',
                        body: { attachmentId: 'BODY', size: 1_060_393 },
                      },
                    ],
                  },
                ],
              },
            },
          }),
          attachments: {
            get: async (params: unknown) => {
              reads.push(params);
              return { data: { data: b64('REAL BODY') } };
            },
          },
        },
      },
    } as unknown as gmail_v1.Gmail;
    const result = schema.output.parse(await handler(gmail, { messageId: 'M1' }));
    expect(reads).toEqual([{ userId: 'me', messageId: 'M1', id: 'BODY' }]);
    expect(result.plaintextBody).toBe('REAL BODY');
    expect(result.htmlBody).toBeUndefined();
    expect(result.attachments).toBeUndefined();
    expect(result.attachmentIds).toBeUndefined();
  });

  it('returns text that is a file only by its disposition as the body', async () => {
    // The payload Gmail returned live on 2026-12-19: the part has an `attachment`
    // disposition, no filename, its data in place, and no attachmentId.
    const reads: unknown[] = [];
    const gmail = {
      users: {
        messages: {
          get: async () => ({
            data: {
              id: 'M1',
              payload: {
                mimeType: 'multipart/mixed',
                filename: '',
                parts: [
                  {
                    partId: '0',
                    mimeType: 'text/plain',
                    filename: '',
                    headers: [{ name: 'Content-Disposition', value: 'attachment' }],
                    body: { size: 13, data: b64('DISPOSED TEXT') },
                  },
                ],
              },
            },
          }),
          attachments: {
            get: async (params: unknown) => {
              reads.push(params);
              return { data: {} };
            },
          },
        },
      },
    } as unknown as gmail_v1.Gmail;
    const result = schema.output.parse(await handler(gmail, { messageId: 'M1' }));
    expect(reads).toEqual([]);
    expect(result.plaintextBody).toBe('DISPOSED TEXT');
    expect(result.htmlBody).toBeUndefined();
    expect(result.attachments).toBeUndefined();
    expect(result.attachmentIds).toBeUndefined();
  });
});
