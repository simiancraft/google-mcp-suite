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

describe('get_document_suggestions', () => {
  const args = { documentId: 'D1' };

  it('requests inline suggestions across tabs and preserves thread and reply order', async () => {
    const captured: Captured = {};
    const suggestions = [
      {
        suggestionId: 's1',
        status: 'OPEN',
        summaryText: 'Insert title',
        summaryHtml: '<b>Insert title</b>',
        headPost: { postId: 'p1', content: 'Title?', author: { displayName: 'Alex' } },
        replies: [
          { postId: 'p3', content: 'Yes', contentHtml: '<b>Yes</b>' },
          { postId: 'p2', deleted: true },
        ],
      },
      { suggestionId: 's2', status: 'ACCEPTED', summaryText: '', replies: [] },
      {},
    ];
    const result = await handler(fakeDocs(captured, { suggestions, comments: [], tabs: [] }), args);
    expect(captured.params).toEqual({
      documentId: 'D1',
      includeTabsContent: true,
      commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED',
      suggestionsViewMode: 'SUGGESTIONS_INLINE',
    });
    expect(schema.output.parse(result)).toEqual({ ...args, suggestions });
  });

  it('returns an empty list for omitted or empty suggestions', async () => {
    for (const data of [{}, { suggestions: [] }]) {
      const result = await handler(fakeDocs({}, data), args);
      expect(schema.output.parse(result)).toEqual({ ...args, suggestions: [] });
    }
  });
});
