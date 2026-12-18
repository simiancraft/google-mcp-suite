import type { docs_v1 } from '@googleapis/docs';
import type { z } from 'zod';
import { projectCommentThread } from '../../lib/comment.js';
import type { schema } from './schema.js';

type Output = z.infer<typeof schema.output>;

function projectTabs(tabs: docs_v1.Schema$Tab[] = []): Output['tabs'] {
  return tabs.flatMap(({ tabProperties, documentTab, childTabs }) => {
    const commentAnchors = Object.fromEntries(
      Object.entries(documentTab?.commentAnchors ?? {}).map(([id, anchor]) => [
        id,
        {
          anchorId: anchor.anchorId ?? id,
          ranges: (anchor.ranges ?? []).map((range) => ({
            tabId: range.tabId ?? undefined,
            segmentId: range.segmentId ?? undefined,
            startIndex: range.startIndex ?? undefined,
            endIndex: range.endIndex ?? undefined,
          })),
        },
      ]),
    );
    return [
      { tabId: tabProperties?.tabId ?? undefined, commentAnchors },
      ...projectTabs(childTabs),
    ];
  });
}

export async function handler(
  docs: docs_v1.Docs,
  {
    documentId,
    commentsViewMode = 'COMMENTS_VIEW_MODE_OMITTED',
    suggestionsViewMode,
  }: z.infer<typeof schema.input>,
): Promise<Output> {
  if (commentsViewMode === 'COMMENTS_VIEW_MODE_INCLUDED') {
    suggestionsViewMode ??= 'SUGGESTIONS_INLINE';
    if (suggestionsViewMode !== 'SUGGESTIONS_INLINE') {
      throw new Error('COMMENTS_VIEW_MODE_INCLUDED requires SUGGESTIONS_INLINE.');
    }
  } else if (
    commentsViewMode !== 'COMMENTS_VIEW_MODE_OMITTED' &&
    suggestionsViewMode?.startsWith('PREVIEW_')
  ) {
    throw new Error('Suggestion previews require COMMENTS_VIEW_MODE_OMITTED.');
  }
  const { data } = await docs.documents.get({
    documentId,
    includeTabsContent: true,
    commentsViewMode,
    ...(suggestionsViewMode !== undefined && { suggestionsViewMode }),
  });
  return {
    documentId,
    comments: (data.comments ?? []).map(projectCommentThread),
    tabs: projectTabs(data.tabs),
  };
}
