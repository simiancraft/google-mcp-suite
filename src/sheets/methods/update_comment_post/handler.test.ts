import { describe, expect, it, mock } from 'bun:test';
import type { sheets_v4 } from '@googleapis/sheets';
import { methods } from '../registry.js';

describe('update_comment_post', () => {
  const { handler, schema } = methods.update_comment_post;
  const input = { spreadsheetId: 'SS', commentId: 'thread', postId: 'reply', content: 'Hello' };

  it('sends exactly one updateCommentPost request', async () => {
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
            requests: [
              { updateCommentPost: { commentId: 'thread', postId: 'reply', content: 'Hello' } },
            ],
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

  it('limits text by UTF-8 byte length', () => {
    expect(schema.input.safeParse({ ...input, content: 'é'.repeat(1024) }).success).toBe(true);
    expect(schema.input.safeParse({ ...input, content: 'é'.repeat(1025) }).success).toBe(false);
    expect(schema.input.safeParse({ ...input, content: '' }).success).toBe(false);
  });
});
