import { describe, expect, it, mock } from 'bun:test';
import type { sheets_v4 } from '@googleapis/sheets';
import { methods } from '../registry.js';

describe('add_comment_reply', () => {
  const { handler, schema } = methods.add_comment_reply;
  const input = { spreadsheetId: 'SS', commentId: 'thread', content: 'Hello' };

  it('sends exactly one addCommentReply request', async () => {
    const created = { postId: 'reply', content: 'Hello' };
    const batchUpdate = mock(
      async (_params: sheets_v4.Params$Resource$Spreadsheets$Batchupdate) => ({
        data: { replies: [{ addCommentReply: { post: created } }] },
      }),
    );
    const sheets = { spreadsheets: { batchUpdate } } as unknown as sheets_v4.Sheets;
    const result = await handler(sheets, schema.input.parse(input));
    expect(batchUpdate.mock.calls).toEqual([
      [
        {
          spreadsheetId: 'SS',
          requestBody: {
            requests: [{ addCommentReply: { commentId: 'thread', post: { content: 'Hello' } } }],
          },
        },
      ],
    ]);
    expect(schema.output.parse(result)).toEqual(created);
  });

  it.each(Object.keys(input))('requires %s', (field) => {
    expect(schema.input.safeParse({ ...input, [field]: undefined }).success).toBe(false);
  });
  it('rejects a missing creation result', async () => {
    const sheets = {
      spreadsheets: { batchUpdate: async () => ({ data: {} }) },
    } as unknown as sheets_v4.Sheets;
    await expect(handler(sheets, schema.input.parse(input))).rejects.toThrow('Google returned no');
  });
  it('limits text by UTF-8 byte length', () => {
    expect(schema.input.safeParse({ ...input, content: 'é'.repeat(1024) }).success).toBe(true);
    expect(schema.input.safeParse({ ...input, content: 'é'.repeat(1025) }).success).toBe(false);
    expect(schema.input.safeParse({ ...input, content: '' }).success).toBe(false);
  });
});
