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
              ],
            },
          };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
}

describe('get_thread', () => {
  it('projects the thread messages, decoding the plaintext body', async () => {
    const requests: unknown[] = [];
    const result = await handler(fakeGmail(requests), { threadId: 'T1' });
    expect(requests).toEqual([{ userId: 'me', id: 'T1', format: 'full' }]);
    expect(result.id).toBe('T1');
    expect(result.historyId).toBe('120');
    expect(result.messages[0]).toMatchObject({
      id: 'M1',
      historyId: '119',
      subject: 'Re: Hello',
      sender: { address: 'a@example.com' },
      plaintextBody: 'Full body',
      attachmentIds: ['A1'],
      attachments: [
        { id: 'A1', partId: '1.0', filename: 'file.pdf', mimeType: 'application/pdf' },
        { partId: '1.1', filename: 'inline.png', mimeType: 'image/png' },
      ],
    });
    expect(schema.output.parse(result).messages[0]?.raw).toBeUndefined();
  });

  it('limits MINIMAL to metadata even if the response contains MIME parts', async () => {
    const requests: unknown[] = [];
    const result = await handler(fakeGmail(requests), { threadId: 'T1', messageFormat: 'MINIMAL' });
    expect(requests).toEqual([{ userId: 'me', id: 'T1', format: 'metadata' }]);
    const [message] = schema.output.parse(result).messages;
    expect(JSON.parse(JSON.stringify(message))).toEqual({
      id: 'M1',
      historyId: '119',
      threadId: 'T1',
      labelIds: [],
      internalDate: '1700000000000',
      sizeEstimate: 0,
      viewUrl: 'https://mail.google.com/mail/#all/M1',
      snippet: 'body preview',
      subject: 'Re: Hello',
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
    });
  });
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
