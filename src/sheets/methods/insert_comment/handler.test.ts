import { describe, expect, it, mock } from 'bun:test';
import type { sheets_v4 } from '@googleapis/sheets';
import { methods } from '../registry.js';

describe('insert_comment', () => {
  const { handler, schema } = methods.insert_comment;
  const input = {
    spreadsheetId: 'SS',
    coordinate: { sheetId: 0, rowIndex: 2, columnIndex: 4 },
    content: 'Hello',
  };

  it('sends exactly one insertComment request', async () => {
    const created = {
      commentId: 'thread',
      anchorId: 'anchor',
      headPost: { postId: 'head', content: 'Hello' },
    };
    const batchUpdate = mock(
      async (_params: sheets_v4.Params$Resource$Spreadsheets$Batchupdate) => ({
        data: { replies: [{ insertComment: { commentThread: created } }] },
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
              {
                insertComment: {
                  coordinate: { sheetId: 0, rowIndex: 2, columnIndex: 4 },
                  content: 'Hello',
                },
              },
            ],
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
