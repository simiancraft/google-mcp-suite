import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { projectToolFilter } from '../../lib/tool-filter.js';
import type { schema } from './schema.js';

export async function handler(
  gmail: gmail_v1.Gmail,
  { pageSize = 20, pageToken }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  // REST returns all filters. Resume at an absolute offset even if pageSize changes.
  const offset = pageToken === undefined ? 0 : Number(pageToken);
  if (
    pageToken !== undefined &&
    (!Number.isSafeInteger(offset) || offset < 1 || String(offset) !== pageToken)
  ) {
    throw new Error('Invalid list_filters pageToken.');
  }
  const { data } = await gmail.users.settings.filters.list({ userId: 'me' });
  const all = data.filter ?? [];
  const end = offset + pageSize;
  return {
    filters: all.slice(offset, end).map(projectToolFilter),
    ...(end < all.length ? { nextPageToken: String(end) } : {}),
  };
}
