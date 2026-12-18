import { expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { handler } from './handler.js';
import { schema } from './schema.js';

it('sends one addCommentReply for each thread target and preserves failure state without a reply', async () => {
  for (const request of [
    { commentId: 'c', post: { content: 'Reassign', assigneeEmail: 'a@example.com' } },
    { suggestionId: 's', post: { content: 'Reply' } },
    { commentId: 'c', post: { commentAction: 'RESOLVE' } },
    { commentId: 'c', post: { commentAction: 'REOPEN', content: '' } },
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
      { documentId: 'D', requestBody: { requests: [{ addCommentReply: request }] } },
    ]);
    expect(schema.output.parse(result)).toEqual({
      documentId: 'D',
      commentUpdateState: 'ALL_FAILED_UNKNOWN_REASON',
    });
  }
});

it('requires exactly one nonempty thread ID', () => {
  const input = { documentId: 'D', post: { content: 'Reply' } };
  for (const target of [
    {},
    { commentId: 'c', suggestionId: 's' },
    { commentId: '' },
    { suggestionId: '' },
  ]) {
    expect(schema.input.safeParse({ ...input, ...target }).success).toBe(false);
  }
});

it('projects the returned post with its author', async () => {
  const post = { postId: 'p', content: 'Reply', author: { displayName: 'Editor', me: true } };
  const docs = {
    documents: {
      batchUpdate: async () => ({ data: { replies: [{ addCommentReply: { post } }] } }),
    },
  } as unknown as docs_v1.Docs;
  const result = await handler(docs, {
    documentId: 'D',
    commentId: 'c',
    post: { content: 'Reply' },
  });
  expect(schema.output.parse(result)).toEqual({ documentId: 'D', post });
});

it('rejects output fields, invalid actions, and invalid assignments', () => {
  const input = { documentId: 'D', commentId: 'c' };
  const assigneeEmail = 'a@example.com';
  for (const post of [
    {},
    { content: '' },
    { content: '🐵'.repeat(513) },
    { content: 'ok', assigneeEmail: '🐵'.repeat(513) },
    { commentAction: 'NO_COMMENT_ACTION_CHANGE' },
    { commentAction: 'ACCEPT', content: 'ok' },
    { commentAction: 'RESOLVE', assigneeEmail },
    { commentAction: 'REOPEN', assigneeEmail, content: 'ok' },
    { content: 'ok', author: { me: true } },
    { content: 'ok', postId: 'p' },
    { content: 'ok', suggestionAction: 'ACCEPT' },
    { content: 'ok', contentHtml: 'html' },
  ]) {
    expect(schema.input.safeParse({ ...input, post }).success).toBe(false);
  }
  for (const post of [
    { content: 'ok', assigneeEmail },
    { content: 'ok', commentAction: 'RESOLVE' },
  ]) {
    expect(schema.input.safeParse({ documentId: 'D', suggestionId: 's', post }).success).toBe(
      false,
    );
  }
});
