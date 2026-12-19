import { describe, expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { handler } from './handler.js';
import { schema } from './schema.js';

describe('delete_comment', () => {
  it('requires both IDs and rejects post and suggestion selectors', () => {
    const input = { documentId: 'D1', commentId: 'c1' };
    for (const invalid of [
      { documentId: 'D1' },
      { commentId: 'c1' },
      { ...input, documentId: '' },
      { ...input, commentId: '' },
      { ...input, postId: 'p1' },
      { ...input, suggestionId: 's1' },
    ]) {
      expect(schema.input.safeParse(invalid).success).toBe(false);
    }
  });

  it('returns only the receipt when Docs supplies an empty reply and no update state', async () => {
    const docs = {
      documents: {
        batchUpdate: async () => ({
          data: { replies: [{}], writeControl: { requiredRevisionId: 'rev-2' } },
        }),
      },
    } as unknown as docs_v1.Docs;
    const result = await handler(docs, { documentId: 'D1', commentId: 'c1' });
    expect(result).toStrictEqual({ documentId: 'D1', revisionId: 'rev-2' });
    expect(schema.output.parse(result)).toEqual(result);
  });

  for (const commentUpdateState of ['ALL_SAVED', 'ALL_FAILED_UNKNOWN_REASON']) {
    it(`sends one thread deletion and returns ${commentUpdateState} without a reply`, async () => {
      const calls: docs_v1.Params$Resource$Documents$Batchupdate[] = [];
      const docs = {
        documents: {
          batchUpdate: async (params: docs_v1.Params$Resource$Documents$Batchupdate) => {
            calls.push(params);
            return { data: { commentUpdateState } };
          },
        },
      } as unknown as docs_v1.Docs;
      const result = await handler(docs, { documentId: 'D1', commentId: 'c1' });
      expect(calls).toStrictEqual([
        {
          documentId: 'D1',
          requestBody: { requests: [{ deleteComment: { commentId: 'c1' } }] },
        },
      ]);
      expect(schema.output.parse(result)).toEqual({ documentId: 'D1', commentUpdateState });
    });
  }
});
