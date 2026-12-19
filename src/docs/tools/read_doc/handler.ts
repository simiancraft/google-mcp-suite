import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import type { DocsClient } from '../../operation.js';
import type { schema } from './schema.js';

export async function handler(
  docs: DocsClient,
  { documentId, commentsIncluded }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await docs.documents.get({ documentId, includeTabsContent: true });
  if (!commentsIncluded) return { content: { ...data } };

  const comments: drive_v3.Schema$Comment[] = [];
  let pageToken: string | undefined;
  do {
    const page = await docs.comments.list({
      fileId: documentId,
      fields: 'nextPageToken,comments(*)',
      ...(pageToken && { pageToken }),
    });
    comments.push(...(page.data.comments ?? []));
    pageToken = page.data.nextPageToken ?? undefined;
  } while (pageToken);
  return { content: { ...data, comments } };
}
