import { expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { handler } from './handler.js';
import { schema } from './schema.js';

it('sends one deleteCommentReply for each thread target and preserves failure state without a reply', async () => {
  for (const request of [
    { commentId: 'c', postId: 'reply' },
    { suggestionId: 's', postId: 'reply' },
  ]) {
    const calls: docs_v1.Params$Resource$Documents$Batchupdate[] = [];
    const docs = {
      documents: {
        batchUpdate: async (params: docs_v1.Params$Resource$Documents$Batchupdate) => {
          calls.push(params);
          return { data: { commentUpdateState: 'ALL_FAILED_UNKNOWN_REASON', replies: [] } };
        },
      },
    } as unknown as docs_v1.Docs;
    const result = await handler(docs, schema.input.parse({ documentId: 'D', ...request }));
    expect(calls).toStrictEqual([
      { documentId: 'D', requestBody: { requests: [{ deleteCommentReply: request }] } },
    ]);
    expect(schema.output.parse(result)).toEqual({
      documentId: 'D',
      commentUpdateState: 'ALL_FAILED_UNKNOWN_REASON',
    });
  }
});

it('requires exactly one nonempty thread ID', () => {
  const input = { documentId: 'D', postId: 'reply' };
  for (const target of [
    {},
    { commentId: 'c', suggestionId: 's' },
    { commentId: '' },
    { suggestionId: '' },
  ]) {
    expect(schema.input.safeParse({ ...input, ...target }).success).toBe(false);
  }
});

it('requires a post ID', () => {
  const input = { documentId: 'D', commentId: 'c', postId: 'reply' };
  for (const postId of [undefined, ''])
    expect(schema.input.safeParse({ ...input, postId }).success).toBe(false);
});
