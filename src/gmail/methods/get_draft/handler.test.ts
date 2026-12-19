import { describe, expect, it } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { handler } from './handler.js';
import { schema } from './schema.js';

function fakeGmail(): gmail_v1.Gmail {
  return {
    users: {
      drafts: {
        get: async () => ({
          data: {
            id: 'D1',
            message: {
              id: 'M1',
              threadId: 'T1',
              payload: { headers: [{ name: 'Subject', value: 'Hi' }] },
            },
          },
        }),
      },
    },
  } as unknown as gmail_v1.Gmail;
}

describe('get_draft', () => {
  it('projects the draft', async () => {
    const result = await handler(fakeGmail(), { draftId: 'D1' });
    expect(result).toMatchObject({ id: 'D1', messageId: 'M1', threadId: 'T1', subject: 'Hi' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('reads a body Gmail stores behind attachmentId', async () => {
    const b64 = (text: string) => Buffer.from(text).toString('base64url');
    const reads: unknown[] = [];
    const gmail = {
      users: {
        drafts: {
          get: async (params: unknown) => {
            expect(params).toEqual({ userId: 'me', id: 'D1', format: 'full' });
            return {
              data: {
                id: 'D1',
                message: {
                  id: 'M1',
                  payload: {
                    mimeType: 'multipart/alternative',
                    parts: [
                      { mimeType: 'text/plain', body: { data: b64('Plain body') } },
                      { mimeType: 'text/html', filename: '', body: { attachmentId: 'BODY' } },
                    ],
                  },
                },
              },
            };
          },
        },
        messages: {
          attachments: {
            get: async (params: unknown) => {
              reads.push(params);
              return { data: { data: b64('<p>Large HTML body</p>') } };
            },
          },
        },
      },
    } as unknown as gmail_v1.Gmail;
    const result = schema.output.parse(await handler(gmail, { draftId: 'D1' }));
    expect(reads).toEqual([{ userId: 'me', messageId: 'M1', id: 'BODY' }]);
    expect(result).toMatchObject({
      id: 'D1',
      plaintextBody: 'Plain body',
      htmlBody: '<p>Large HTML body</p>',
    });
  });

  it('returns the stored body, not a text file with inline data that precedes it', async () => {
    const b64 = (text: string) => Buffer.from(text).toString('base64url');
    const reads: unknown[] = [];
    const gmail = {
      users: {
        drafts: {
          get: async () => ({
            data: {
              id: 'D1',
              message: {
                id: 'M1',
                payload: {
                  mimeType: 'multipart/mixed',
                  parts: [
                    { mimeType: 'text/plain', filename: 'notes.txt', body: { data: b64('FILE') } },
                    { mimeType: 'text/plain', filename: '', body: { attachmentId: 'BODY' } },
                  ],
                },
              },
            },
          }),
        },
        messages: {
          attachments: {
            get: async (params: unknown) => {
              reads.push(params);
              return { data: { data: b64('REAL BODY') } };
            },
          },
        },
      },
    } as unknown as gmail_v1.Gmail;
    const result = schema.output.parse(await handler(gmail, { draftId: 'D1' }));
    expect(reads).toEqual([{ userId: 'me', messageId: 'M1', id: 'BODY' }]);
    expect(result.plaintextBody).toBe('REAL BODY');
    expect(result.htmlBody).toBeUndefined();
  });
  it('returns the stored body, not text with an attachment disposition that precedes it', async () => {
    const b64 = (text: string) => Buffer.from(text).toString('base64url');
    const reads: unknown[] = [];
    const gmail = {
      users: {
        drafts: {
          get: async () => ({
            data: {
              id: 'D1',
              message: {
                id: 'M1',
                payload: {
                  mimeType: 'multipart/mixed',
                  parts: [
                    {
                      mimeType: 'text/plain',
                      filename: '',
                      headers: [{ name: 'Content-Disposition', value: 'attachment' }],
                      body: { data: b64('FILE') },
                    },
                    { mimeType: 'text/plain', filename: '', body: { attachmentId: 'BODY' } },
                  ],
                },
              },
            },
          }),
        },
        messages: {
          attachments: {
            get: async (params: unknown) => {
              reads.push(params);
              return { data: { data: b64('REAL BODY') } };
            },
          },
        },
      },
    } as unknown as gmail_v1.Gmail;
    const result = schema.output.parse(await handler(gmail, { draftId: 'D1' }));
    expect(reads).toEqual([{ userId: 'me', messageId: 'M1', id: 'BODY' }]);
    expect(result.plaintextBody).toBe('REAL BODY');
    expect(result.htmlBody).toBeUndefined();
  });

  it('returns the stored body inside a part with that disposition, not a sibling that carries it itself', async () => {
    const b64 = (text: string) => Buffer.from(text).toString('base64url');
    const disposition = [{ name: 'Content-Disposition', value: 'attachment' }];
    const reads: unknown[] = [];
    const gmail = {
      users: {
        drafts: {
          get: async () => ({
            data: {
              id: 'D1',
              message: {
                id: 'M1',
                payload: {
                  mimeType: 'multipart/mixed',
                  parts: [
                    {
                      mimeType: 'multipart/mixed',
                      filename: '',
                      headers: disposition,
                      parts: [
                        {
                          mimeType: 'text/plain',
                          filename: '',
                          headers: disposition,
                          body: { data: b64('INNER') },
                        },
                        { mimeType: 'text/plain', filename: '', body: { attachmentId: 'BODY' } },
                      ],
                    },
                  ],
                },
              },
            },
          }),
        },
        messages: {
          attachments: {
            get: async (params: unknown) => {
              reads.push(params);
              return { data: { data: b64('REAL BODY') } };
            },
          },
        },
      },
    } as unknown as gmail_v1.Gmail;
    const result = schema.output.parse(await handler(gmail, { draftId: 'D1' }));
    expect(reads).toEqual([{ userId: 'me', messageId: 'M1', id: 'BODY' }]);
    expect(result.plaintextBody).toBe('REAL BODY');
    expect(result.htmlBody).toBeUndefined();
  });
});
