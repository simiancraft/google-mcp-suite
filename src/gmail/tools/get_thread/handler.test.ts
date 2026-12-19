import { describe, expect, it } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { handler } from './handler.js';
import { schema } from './schema.js';

function fakeGmail(requests: unknown[]): gmail_v1.Gmail {
  return {
    users: {
      threads: {
        get: async (params: unknown) => {
          requests.push(params);
          return {
            data: {
              id: 'T1',
              historyId: '120',
              snippet: 'thread preview',
              messages: [
                {
                  id: 'M1',
                  historyId: '119',
                  threadId: 'T1',
                  labelIds: [],
                  internalDate: '1700000000000',
                  sizeEstimate: 0,
                  raw: 'never return',
                  snippet: 'body preview',
                  payload: {
                    headers: [
                      { name: 'Subject', value: 'Re: Hello' },
                      { name: 'From', value: 'Alice <a@example.com>' },
                      { name: 'To', value: 'Bob <b@example.com>, plain@example.com' },
                      { name: 'to', value: 'Bob <b@example.com>' },
                      { name: 'Cc', value: '' },
                      { name: 'Bcc', value: 'Carol <c@example.com>' },
                      { name: 'BCC', value: 'd@example.com' },
                      { name: 'Message-ID', value: '<not-a-forward@example.com>' },
                    ],
                    mimeType: 'multipart/mixed',
                    parts: [
                      {
                        mimeType: 'text/plain',
                        body: { data: Buffer.from('Full body').toString('base64url') },
                      },
                      {
                        mimeType: 'text/html',
                        body: { data: Buffer.from('<p>Full body</p>').toString('base64url') },
                      },
                      {
                        parts: [
                          {
                            partId: '1.0',
                            filename: 'file.pdf',
                            mimeType: 'application/pdf',
                            body: { attachmentId: 'A1' },
                          },
                          {
                            partId: '1.1',
                            filename: 'inline.png',
                            mimeType: 'image/png',
                            body: { data: 'AQ' },
                          },
                        ],
                      },
                    ],
                  },
                },
                {
                  id: 'M2',
                  payload: {
                    mimeType: 'text/html',
                    body: { data: Buffer.from('<p>Only HTML</p>').toString('base64url') },
                  },
                },
              ],
            },
          };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
}

describe('get_thread', () => {
  const metadata = {
    id: 'M1',
    labelIds: [],
    viewUrl: 'https://mail.google.com/mail/#all/M1',
    sender: { name: 'Alice', address: 'a@example.com' },
    toRecipients: [
      { name: 'Bob', address: 'b@example.com' },
      { address: 'plain@example.com' },
      { name: 'Bob', address: 'b@example.com' },
    ],
    ccRecipients: [],
    bccRecipients: [{ name: 'Carol', address: 'c@example.com' }, { address: 'd@example.com' }],
    addressDisplayNames: [
      { emailAddress: 'a@example.com', displayName: 'Alice' },
      { emailAddress: 'b@example.com', displayName: 'Bob' },
      { emailAddress: 'b@example.com', displayName: 'Bob' },
      { emailAddress: 'c@example.com', displayName: 'Carol' },
    ],
  };
  const minimal = { ...metadata, snippet: 'body preview', subject: 'Re: Hello' };
  const plain = {
    ...minimal,
    plaintextBody: 'Full body',
    attachmentIds: ['A1'],
    attachments: [
      { id: 'A1', partId: '1.0', filename: 'file.pdf', mimeType: 'application/pdf' },
      { partId: '1.1', filename: 'inline.png', mimeType: 'image/png' },
    ],
  };
  for (const [messageFormat, format, expected] of [
    ['METADATA_ONLY', 'metadata', metadata],
    ['MINIMAL', 'metadata', minimal],
    ['PLAIN_TEXT', 'full', plain],
    ['MESSAGE_FORMAT_UNSPECIFIED', 'full', plain],
    [undefined, 'full', plain],
    ['FULL_CONTENT', 'full', { ...plain, htmlBody: '<p>Full body</p>' }],
  ] as const) {
    it(`filters mixed and HTML-only messages for ${messageFormat ?? 'the omitted default'}`, async () => {
      const requests: unknown[] = [];
      const args = schema.input.parse(
        messageFormat ? { threadId: 'T1', messageFormat } : { threadId: 'T1' },
      );
      const result = await handler(fakeGmail(requests), args);
      expect(requests).toEqual([{ userId: 'me', id: 'T1', format }]);
      schema.output.parse(result);
      expect(JSON.parse(JSON.stringify(result))).toEqual({
        id: 'T1',
        historyId: '120',
        messageCount: 2,
        viewUrl: 'https://mail.google.com/mail/#all/T1',
        messages: [
          expected,
          {
            id: 'M2',
            viewUrl: 'https://mail.google.com/mail/#all/M2',
            ...(messageFormat === 'FULL_CONTENT' ? { htmlBody: '<p>Only HTML</p>' } : {}),
          },
        ],
      });
    });
  }
});

it('omits null or absent thread history IDs', async () => {
  for (const data of [{}, { historyId: null }]) {
    const gmail = {
      users: { threads: { get: async () => ({ data: data }) } },
    } as unknown as gmail_v1.Gmail;
    const result = await handler(gmail, { threadId: 'T1' });
    expect(result.historyId).toBeUndefined();
    expect(() => schema.output.parse(result)).not.toThrow();
  }
});
