import { describe, expect, it, mock } from 'bun:test';
import type { sheets_v4 } from '@googleapis/sheets';
import { methods } from '../registry.js';

describe('delete_comment_reply', () => {
  const { handler, schema } = methods.delete_comment_reply;
  const input = { spreadsheetId: 'SS', commentId: 'thread', postId: 'reply' };

  it('sends exactly one deleteCommentReply request', async () => {
    const batchUpdate = mock(
      async (_params: sheets_v4.Params$Resource$Spreadsheets$Batchupdate) => ({
        data: { replies: [{}] },
      }),
    );
    const sheets = { spreadsheets: { batchUpdate } } as unknown as sheets_v4.Sheets;
    const result = await handler(sheets, schema.input.parse(input));
    expect(batchUpdate.mock.calls).toEqual([
      [
        {
          spreadsheetId: 'SS',
          requestBody: {
            requests: [{ deleteCommentReply: { commentId: 'thread', postId: 'reply' } }],
          },
        },
      ],
    ]);
    expect(schema.output.parse(result)).toEqual({
      spreadsheetId: 'SS',
      commentId: 'thread',
      postId: 'reply',
    });
  });

  it.each(Object.keys(input))('requires %s', (field) => {
    expect(schema.input.safeParse({ ...input, [field]: undefined }).success).toBe(false);
  });
});
