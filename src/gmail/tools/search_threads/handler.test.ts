import { describe, expect, it } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { handler } from './handler.js';
import { schema } from './schema.js';

function fakeGmail(
  page: gmail_v1.Schema$ListThreadsResponse = {
    threads: [{ id: 'T1', historyId: '120', snippet: 'thread preview' }, { id: 'T2' }],
    nextPageToken: 'next',
    resultSizeEstimate: 42,
  },
) {
  const calls: unknown[] = [];
  const gmail = {
    users: {
      threads: {
        list: async (params: unknown) => {
          calls.push(params);
          return { data: page };
        },
        get: async (params: { id: string }) => {
          calls.push(params);
          const messages = Array.from({ length: 7 }, (_, i) => ({
            id: `M${i}`,
            snippet: `preview ${i}`,
            threadId: params.id,
            internalDate: String(i),
            labelIds: ['INBOX'],
            raw: 'raw',
            payload: {
              headers: [
                { name: 'Subject', value: 'Hello' },
                { name: 'From', value: 'Alice <alice@example.com>' },
              ],
            },
          }));
          return { data: params.id === 'T1' ? { messages } : { messages: [], historyId: null } };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
  return { gmail, calls };
}

describe('search_threads', () => {
  for (const view of [undefined, 'THREAD_VIEW_UNSPECIFIED', 'THREAD_VIEW_MINIMAL'] as const) {
    it(`returns message previews and full counts for ${view ?? 'default'}`, async () => {
      const { gmail, calls } = fakeGmail();
      const result = await handler(gmail, schema.input.parse({ view, query: 'is:unread' }));
      expect(calls).toEqual([
        { userId: 'me', q: 'is:unread', maxResults: 20, includeSpamTrash: false },
        { userId: 'me', id: 'T1', format: 'metadata' },
        { userId: 'me', id: 'T2', format: 'metadata' },
      ]);
      expect(schema.output.parse(result)).toEqual(result);
      expect(result).toMatchObject({ nextPageToken: 'next', resultCountEstimate: '42' });
      expect(result).not.toHaveProperty('omittedContent');
      const [thread, empty] = result.threads;
      expect(thread).toMatchObject({
        id: 'T1',
        historyId: '120',
        messageCount: 7,
        viewUrl: 'https://mail.google.com/mail/#all/T1',
      });
      expect(thread).not.toHaveProperty('snippet');
      expect(thread?.messages?.map((m) => m.id)).toEqual(['M2', 'M3', 'M4', 'M5', 'M6']);
      expect(thread?.messages?.[0]).toMatchObject({ subject: 'Hello', snippet: 'preview 2' });
      expect(empty).toMatchObject({ id: 'T2', messages: [], messageCount: 0 });
      expect(empty?.historyId).toBeUndefined();
    });
  }

  it('excludes previews and non-view fields from metadata', async () => {
    const { gmail } = fakeGmail();
    const result = await handler(gmail, { view: 'THREAD_VIEW_METADATA_ONLY' });
    schema.output.parse(result);
    const messages = result.threads[0]?.messages;
    expect(messages).toHaveLength(5);
    for (const message of messages ?? []) {
      expect(message).toMatchObject({
        labelIds: ['INBOX'],
        sender: { address: 'alice@example.com' },
      });
      for (const key of ['snippet', 'subject', 'raw', 'threadId', 'internalDate'])
        expect(message).not.toHaveProperty(key);
    }
  });

  it('summarizes the latest message without reducing the count', async () => {
    const { gmail } = fakeGmail();
    const result = schema.output.parse(await handler(gmail, { view: 'THREAD_VIEW_SUMMARY' }));
    expect(result.threads[0]).toMatchObject({
      messageCount: 7,
      messages: [{ id: 'M6', subject: 'Hello', snippet: 'preview 6' }],
    });
    expect(result.threads[1]?.messages).toEqual([]);
  });

  it('lists only ids without detail calls', async () => {
    const { gmail, calls } = fakeGmail();
    const result = await handler(gmail, {
      view: 'THREAD_VIEW_IDS_ONLY',
      pageToken: 'previous',
      pageSize: 50,
      includeTrash: true,
    });
    expect(calls).toEqual([
      { userId: 'me', maxResults: 50, pageToken: 'previous', includeSpamTrash: true },
    ]);
    expect(result.threads).toStrictEqual([{ id: 'T1' }, { id: 'T2' }]);
    schema.output.parse(result);
  });

  it('preserves empty page tokens and zero estimates without inferring omissions', async () => {
    const { gmail, calls } = fakeGmail({ nextPageToken: 'more', resultSizeEstimate: 0 });
    const result = await handler(gmail, {});
    expect(calls).toHaveLength(1);
    expect(result).toStrictEqual({ threads: [], nextPageToken: 'more', resultCountEstimate: '0' });
    schema.output.parse(result);
    expect(schema.output.shape).not.toHaveProperty('omittedContent');
  });
});
