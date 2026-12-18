import { describe, expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params?: docs_v1.Params$Resource$Documents$Get };

function fakeDocs(captured: Captured, data: docs_v1.Schema$Document): docs_v1.Docs {
  return {
    documents: {
      get: async (params: docs_v1.Params$Resource$Documents$Get) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as docs_v1.Docs;
}

describe('get_document', () => {
  it('gets the document and projects body blocks to text with indices', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeDocs(captured, {
        documentId: 'D1',
        title: 'Notes',
        revisionId: 'rev-7',
        body: {
          content: [
            { endIndex: 1, sectionBreak: {} },
            {
              startIndex: 1,
              endIndex: 14,
              paragraph: {
                elements: [
                  { textRun: { content: 'Hello ' } },
                  { textRun: { content: 'world.\n' } },
                ],
              },
            },
            { startIndex: 14, endIndex: 20, table: { rows: 2, columns: 3 } },
          ],
        },
      }),
      { documentId: 'D1' },
    );
    expect(captured.params).toStrictEqual({ documentId: 'D1' });
    expect(result).toEqual({
      documentId: 'D1',
      title: 'Notes',
      revisionId: 'rev-7',
      content: [
        { endIndex: 1, type: 'sectionBreak' },
        { startIndex: 1, endIndex: 14, type: 'paragraph', text: 'Hello world.\n' },
        { startIndex: 14, endIndex: 20, type: 'table', rows: 2, columns: 3 },
      ],
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it.each([
    ['DEFAULT_FOR_CURRENT_ACCESS', 'Default'],
    ['SUGGESTIONS_INLINE', 'Old Revised'],
    ['PREVIEW_SUGGESTIONS_ACCEPTED', 'Revised'],
    ['PREVIEW_WITHOUT_SUGGESTIONS', 'Old'],
  ])('requests and projects the %s view', async (suggestionsViewMode, text) => {
    const captured: Captured = {};
    const params = { documentId: 'D1', suggestionsViewMode };
    const paragraph = { elements: [{ textRun: { content: text } }] };
    const range = { startIndex: 1, endIndex: 1 + text.length };
    const docs = fakeDocs(captured, {
      documentId: 'D1',
      body: { content: [{ ...range, paragraph }] },
    });

    const result = await handler(docs, schema.input.parse(params));

    expect(captured.params).toStrictEqual(params);
    expect(schema.output.parse(result).content).toEqual([{ ...range, type: 'paragraph', text }]);
  });

  it('rejects an unknown suggestions view before dispatch', () => {
    const captured: Captured = {};
    const docs = fakeDocs(captured, {});
    const params = { documentId: 'D1', suggestionsViewMode: 'UNKNOWN' };
    expect(() => handler(docs, schema.input.parse(params))).toThrow();
    expect(captured.params).toBeUndefined();
  });

  it('survives a bare document', async () => {
    const captured: Captured = {};
    const result = await handler(fakeDocs(captured, {}), { documentId: 'D2' });
    expect(result).toEqual({ documentId: '' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });
});
