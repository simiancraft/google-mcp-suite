import { describe, expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params?: docs_v1.Params$Resource$Documents$Batchupdate };

function fakeDocs(
  captured: Captured,
  data: docs_v1.Schema$BatchUpdateDocumentResponse,
): docs_v1.Docs {
  return {
    documents: {
      batchUpdate: async (params: docs_v1.Params$Resource$Documents$Batchupdate) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as docs_v1.Docs;
}

describe('insert_comment', () => {
  const input = { documentId: 'D1', content: 'Review this', range: { startIndex: 1, endIndex: 3 } };
  it('anchors a single assigned comment in a segment on another tab and preserves thread order', async () => {
    const captured: Captured = {};
    const range = { tabId: 't.2', segmentId: 'h1', startIndex: 0, endIndex: 2 };
    const assigneeEmailAddress = 'editor@example.com';
    const commentThread = {
      commentId: 'c1',
      anchorId: 'a1',
      status: 'OPEN',
      plainTextQuote: '🐵',
      headPost: {
        postId: 'p1',
        content: input.content,
        author: { user: 'users/1', displayName: 'Editor', me: true, anonymous: false },
      },
      replies: [
        { postId: 'p3', deleted: true },
        { postId: 'p2', content: 'OK', author: { anonymous: true } },
      ],
    };
    const result = await handler(
      fakeDocs(captured, {
        documentId: 'D1',
        writeControl: { requiredRevisionId: 'r2' },
        commentUpdateState: 'ALL_SAVED',
        replies: [{ insertComment: { commentThread } }],
      }),
      schema.input.parse({ ...input, range, assigneeEmailAddress }),
    );
    expect(captured.params).toStrictEqual({
      documentId: 'D1',
      requestBody: {
        requests: [{ insertComment: { content: input.content, range, assigneeEmailAddress } }],
      },
    });
    expect(schema.output.parse(result)).toEqual({
      documentId: 'D1',
      revisionId: 'r2',
      commentUpdateState: 'ALL_SAVED',
      commentThread,
    });
  });

  it('preserves failure without a reply and omits unrequested fields', async () => {
    const captured: Captured = {};
    const commentUpdateState = 'ALL_FAILED_UNKNOWN_REASON';
    const result = await handler(fakeDocs(captured, { commentUpdateState }), input);
    expect(captured.params).toStrictEqual({
      documentId: 'D1',
      requestBody: {
        requests: [{ insertComment: { content: input.content, range: input.range } }],
      },
    });
    expect(schema.output.parse(result)).toEqual({ documentId: 'D1', commentUpdateState });
  });

  it('allows absent state, head, and replies', async () => {
    const result = await handler(
      fakeDocs({}, { replies: [{ insertComment: { commentThread: { commentId: 'c1' } } }] }),
      input,
    );
    expect(schema.output.parse(result)).toEqual({
      documentId: 'D1',
      commentThread: { commentId: 'c1', replies: [] },
    });
  });

  it('rejects invalid ranges before dispatch', () => {
    for (const range of [
      { startIndex: 0, endIndex: 1 },
      { startIndex: 2, endIndex: 2 },
      { startIndex: 3, endIndex: 2 },
      { startIndex: 1.5, endIndex: 2 },
      { ...input.range, tabId: '' },
    ]) {
      expect(schema.input.safeParse({ ...input, range }).success).toBe(false);
    }
  });

  it('checks nonempty content and UTF-8 byte limits', () => {
    const content = '🐵'.repeat(512);
    expect(schema.input.safeParse({ ...input, content }).success).toBe(true);
    for (const fields of [
      { content: '' },
      { content: `${content}a` },
      { assigneeEmailAddress: `${content}a` },
    ]) {
      expect(schema.input.safeParse({ ...input, ...fields }).success).toBe(false);
    }
  });
});
