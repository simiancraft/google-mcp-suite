import { describe, expect, it } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { handler } from './handler.js';
import { schema } from './schema.js';

const metadata = {
  id: 'D1',
  threadId: 'T9',
  toRecipients: [{ address: 'x@example.com' }, { address: 'y@example.com' }],
  ccRecipients: [{ address: 'c@example.com' }],
  bccRecipients: [{ address: 'b@example.com' }],
  date: 'Tue, 1 Dec 2026 12:00:00 +0000',
};

function fakeGmail(calls: unknown[], drafts = [{ id: 'D1' }]): gmail_v1.Gmail {
  return {
    users: {
      drafts: {
        list: async (params: unknown) => {
          calls.push(params);
          return { data: { drafts, nextPageToken: 'next', resultSizeEstimate: 15 } };
        },
        get: async (params: unknown) => {
          calls.push(params);
          return {
            data: {
              id: 'D1',
              message: {
                id: 'M1',
                threadId: 'T9',
                snippet: 'Preview',
                labelIds: ['DRAFT'],
                raw: 'hidden',
                payload: {
                  headers: [
                    { name: 'Subject', value: 'Draft subject' },
                    { name: 'From', value: 'Jane <j@example.com>' },
                    { name: 'To', value: 'x@example.com, y@example.com' },
                    { name: 'Cc', value: 'c@example.com' },
                    { name: 'Bcc', value: 'b@example.com' },
                    { name: 'Date', value: metadata.date },
                  ],
                  parts: ['text/plain', 'text/html'].map((mimeType) => ({
                    mimeType,
                    body: { data: 'SGk' },
                  })),
                },
              },
            },
          };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
}

describe('list_drafts', () => {
  for (const view of [undefined, 'DRAFT_VIEW_UNSPECIFIED', 'DRAFT_VIEW_METADATA_ONLY'] as const) {
    it(`limits ${view ?? 'default'} to metadata even with extra REST fields`, async () => {
      const calls: unknown[] = [];
      const result = await handler(fakeGmail(calls), view ? { view } : {});
      expect(calls).toEqual([
        { userId: 'me', maxResults: 20 },
        { userId: 'me', id: 'D1', format: 'metadata' },
      ]);
      expect(result).toStrictEqual({ drafts: [metadata], nextPageToken: 'next' });
      schema.output.parse(result);
    });
  }

  it('hydrates full content and forwards pagination and query', async () => {
    const calls: unknown[] = [];
    const result = await handler(
      fakeGmail(calls),
      schema.input.parse({
        view: 'DRAFT_VIEW_FULL',
        pageSize: 50,
        pageToken: 'p',
        query: 'from:me',
      }),
    );
    expect(calls).toEqual([
      { userId: 'me', maxResults: 50, pageToken: 'p', q: 'from:me' },
      { userId: 'me', id: 'D1', format: 'full' },
    ]);
    expect(schema.output.parse(result)).toStrictEqual({
      drafts: [
        {
          ...metadata,
          subject: 'Draft subject',
          messageId: 'M1',
          sender: { name: 'Jane', address: 'j@example.com' },
          snippet: 'Preview',
          labelIds: ['DRAFT'],
          plaintextBody: 'Hi',
          htmlBody: 'Hi',
          viewUrl: 'https://mail.google.com/mail/#drafts/T9',
        },
      ],
      nextPageToken: 'next',
    });
  });

  it('preserves an empty page token without inferring omissions from the estimate', async () => {
    const calls: unknown[] = [];
    const result = await handler(fakeGmail(calls, []), {});
    expect(calls).toEqual([{ userId: 'me', maxResults: 20 }]);
    expect(result).toStrictEqual({ drafts: [], nextPageToken: 'next' });
    schema.output.parse(result);
  });

  it('rejects invalid views and page sizes', () => {
    for (const args of [{ view: 'FULL' }, { pageSize: 0 }, { pageSize: 51 }, { pageSize: 1.5 }]) {
      expect(schema.input.safeParse(args).success).toBe(false);
    }
  });
});
