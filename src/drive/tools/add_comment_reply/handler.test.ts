import { expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { REPLY_FIELDS } from '../../lib/comment.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

const thread = { fileId: 'F1', commentId: 'C1' };

it('posts only content and projects the returned reply as a Post', async () => {
  const calls: drive_v3.Params$Resource$Replies$Create[] = [];
  const modifiedTime = '2026-12-04T12:00:00Z';
  const drive = {
    replies: {
      create: async (params: drive_v3.Params$Resource$Replies$Create) => {
        calls.push(params);
        return {
          data: { id: 'R1', content: 'Done', author: { displayName: 'Sam' }, modifiedTime },
        };
      },
    },
  } as unknown as drive_v3.Drive;
  const result = await handler(drive, schema.input.parse({ ...thread, replyContent: 'Done' }));
  expect(calls).toStrictEqual([
    { ...thread, requestBody: { content: 'Done' }, fields: REPLY_FIELDS },
  ]);
  expect(schema.output.parse(result)).toEqual({
    postId: 'R1',
    content: 'Done',
    authorName: 'Sam',
    modifiedTime,
  });
});

it('requires non-empty replyContent and rejects REST actions', () => {
  for (const input of [{}, { replyContent: '' }, { replyContent: 'Done', action: 'resolve' }]) {
    expect(schema.input.safeParse({ ...thread, ...input }).success).toBe(false);
  }
});
