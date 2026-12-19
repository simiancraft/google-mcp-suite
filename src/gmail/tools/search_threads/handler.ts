import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { projectMessageMetadata } from '../../lib/message.js';
import { projectThread } from '../../lib/thread.js';
import { preview, type schema } from './schema.js';

export async function handler(
  gmail: gmail_v1.Gmail,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await gmail.users.threads.list(
    forGoogle({
      userId: 'me',
      q: args.query,
      maxResults: args.pageSize ?? 20,
      pageToken: args.pageToken,
      includeSpamTrash: args.includeTrash ?? false,
    }),
  );

  const fields =
    args.view === 'THREAD_VIEW_METADATA_ONLY'
      ? preview.omit({ subject: true, snippet: true })
      : preview;
  const limit = args.view === 'THREAD_VIEW_SUMMARY' ? 1 : 5;
  const threads = await Promise.all(
    (data.threads ?? []).map(async (stub) => {
      const id = stub.id ?? '';
      if (args.view === 'THREAD_VIEW_IDS_ONLY') return { id };

      const { data: detail } = await gmail.users.threads.get({
        userId: 'me',
        id,
        format: 'metadata',
      });
      const thread = projectThread(
        { ...detail, messages: detail.messages?.slice(-limit) ?? [] },
        id,
        (message) => fields.parse(projectMessageMetadata(message)),
      );
      return {
        ...thread,
        historyId: thread.historyId ?? stub.historyId ?? undefined,
        messageCount: detail.messages?.length,
      };
    }),
  );

  return {
    threads,
    nextPageToken: data.nextPageToken ?? undefined,
    resultCountEstimate: data.resultSizeEstimate?.toString(),
  };
}
