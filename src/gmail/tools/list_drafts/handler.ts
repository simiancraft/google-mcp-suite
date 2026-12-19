import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { projectDraft } from '../../lib/message.js';
import type { schema } from './schema.js';

export async function handler(
  gmail: gmail_v1.Gmail,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const list = await gmail.users.drafts.list(
    forGoogle({
      userId: 'me',
      q: args.query,
      maxResults: args.pageSize ?? 20,
      pageToken: args.pageToken,
    }),
  );

  const format = args.view === 'DRAFT_VIEW_FULL' ? 'full' : 'metadata';
  const stubs = list.data.drafts ?? [];
  const drafts = await Promise.all(
    stubs.map(async (stub) => {
      const { data } = await gmail.users.drafts.get(
        forGoogle({ userId: 'me', id: stub.id ?? undefined, format }),
      );
      return projectDraft(data, format);
    }),
  );

  return { drafts, nextPageToken: list.data.nextPageToken ?? undefined };
}
