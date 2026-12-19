import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { projectMessage } from '../../lib/message.js';
import { sameInstant, searchFilter } from '../../lib/search.js';
import type { schema } from './schema.js';

export async function handler(
  chat: chat_v1.Chat,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { searchParameters, pageSize, pageToken } = args;
  const { data } = await chat.spaces.messages.search({
    parent: 'spaces/-',
    requestBody: forGoogle({
      filter: searchFilter(searchParameters),
      markupSyntax: 'MARKUP_SYNTAX_MARKDOWN',
      pageSize: Math.min(pageSize ?? 25, 100),
      pageToken,
    }),
  });
  const { startTime } = searchParameters;
  const messages = [];
  for (const { message } of data.results ?? []) {
    if (!message || message.privateMessageViewer) continue;
    if (startTime && message.createTime && sameInstant(startTime, message.createTime)) continue;
    messages.push(projectMessage(message));
  }
  return { messages, nextPageToken: data.nextPageToken ?? undefined };
}
