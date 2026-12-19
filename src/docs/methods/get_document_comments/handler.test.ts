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

describe('get_document_comments', () => {
  const documentId = 'D1';
  const omitted = 'COMMENTS_VIEW_MODE_OMITTED';
  const included = 'COMMENTS_VIEW_MODE_INCLUDED';
  const access = 'COMMENTS_VIEW_MODE_DEFAULT_FOR_CURRENT_ACCESS';
  const inline = 'SUGGESTIONS_INLINE';
  const previews = ['PREVIEW_SUGGESTIONS_ACCEPTED', 'PREVIEW_WITHOUT_SUGGESTIONS'] as const;

  for (const modes of [
    {},
    { commentsViewMode: omitted },
    { commentsViewMode: access },
    { commentsViewMode: access, suggestionsViewMode: 'DEFAULT_FOR_CURRENT_ACCESS' },
    { commentsViewMode: included, suggestionsViewMode: inline },
    ...previews.map((suggestionsViewMode) => ({ commentsViewMode: omitted, suggestionsViewMode })),
  ]) {
    it(`reads all tabs with ${JSON.stringify(modes)}`, async () => {
      const captured: Captured = {};
      const result = await handler(
        fakeDocs(captured, {}),
        schema.input.parse({ documentId, ...modes }),
      );
      expect(captured.params).toStrictEqual({
        documentId,
        includeTabsContent: true,
        commentsViewMode: omitted,
        ...modes,
      });
      expect(schema.output.parse(result)).toEqual({ documentId, comments: [], tabs: [] });
    });
  }

  for (const commentsViewMode of [included, access]) {
    for (const suggestionsViewMode of [
      ...previews,
      ...(commentsViewMode === included ? ['DEFAULT_FOR_CURRENT_ACCESS'] : []),
    ]) {
      it(`rejects ${commentsViewMode} with ${suggestionsViewMode} before dispatch`, async () => {
        const captured: Captured = {};
        const args = schema.input.parse({ documentId, commentsViewMode, suggestionsViewMode });
        await expect(handler(fakeDocs(captured, {}), args)).rejects.toThrow();
        expect(captured.params).toBeUndefined();
      });
    }
  }

  it('selects inline suggestions and preserves shared anchors and all child ranges', async () => {
    const captured: Captured = {};
    const comments = [
      {
        commentId: 'c1',
        anchorId: 'a',
        headPost: { postId: 'p', author: { displayName: 'Jo' } },
        replies: [{ postId: 'r', deleted: true }],
      },
      { commentId: 'c2', anchorId: 'a' },
    ];
    const ranges = [
      { tabId: 'child', startIndex: 1, endIndex: 3 },
      { segmentId: 'h', startIndex: 0, endIndex: 2 },
    ];
    const result = await handler(
      fakeDocs(captured, {
        comments,
        tabs: [
          {
            tabProperties: { tabId: 'parent' },
            childTabs: [
              {
                tabProperties: { tabId: 'child' },
                documentTab: { commentAnchors: { a: { anchorId: 'a', ranges } } },
              },
            ],
          },
          { tabProperties: { tabId: 'next' }, documentTab: { commentAnchors: { b: {} } } },
        ],
      }),
      { documentId, commentsViewMode: included },
    );
    expect(captured.params).toStrictEqual({
      documentId,
      includeTabsContent: true,
      commentsViewMode: included,
      suggestionsViewMode: inline,
    });
    expect(schema.output.parse(result)).toEqual({
      documentId,
      comments: comments.map((comment) => ({ ...comment, replies: comment.replies ?? [] })),
      tabs: [
        { tabId: 'parent', commentAnchors: {} },
        { tabId: 'child', commentAnchors: { a: { anchorId: 'a', ranges } } },
        { tabId: 'next', commentAnchors: { b: { anchorId: 'b', ranges: [] } } },
      ],
    });
  });
});
