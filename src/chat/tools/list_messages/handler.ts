import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { projectMessage } from '../../lib/message.js';
import type { schema } from './schema.js';

export async function handler(
  chat: chat_v1.Chat,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { conversationId, threadId, startTime, endTime, pageSize, pageToken } = args;
  const filters = [];
  if (startTime) filters.push(`create_time > ${JSON.stringify(startTime)}`);
  if (endTime) filters.push(`create_time < ${JSON.stringify(endTime)}`);
  if (threadId) {
    if (
      !/^spaces\/[\w-]+\/threads\/[\w-]+$/.test(threadId) ||
      !threadId.startsWith(`${conversationId}/threads/`)
    )
      throw new Error('threadId must identify a thread in conversationId');
    filters.push(`thread.name = ${threadId}`);
  }
  const { data } = await chat.spaces.messages.list(
    forGoogle({
      parent: conversationId,
      markupSyntax: 'MARKUP_SYNTAX_MARKDOWN',
      orderBy: 'create_time DESC',
      pageSize: Math.min(pageSize ?? 20, 50),
      pageToken,
      filter: filters.join(' AND ') || undefined,
    }),
  );
  return {
    messages: (data.messages ?? []).filter((m) => !m.privateMessageViewer).map(projectMessage),
    nextPageToken: data.nextPageToken ?? undefined,
  };
}
