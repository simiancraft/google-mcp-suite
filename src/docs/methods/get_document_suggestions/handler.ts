import type { docs_v1 } from '@googleapis/docs';
import type { z } from 'zod';
import { schema } from './schema.js';

export async function handler(
  docs: docs_v1.Docs,
  { documentId }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await docs.documents.get({
    documentId,
    includeTabsContent: true,
    commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED',
    suggestionsViewMode: 'SUGGESTIONS_INLINE',
  });
  return schema.output.parse({ documentId, suggestions: data.suggestions ?? [] });
}
