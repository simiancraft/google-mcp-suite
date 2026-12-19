import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { projectMessage } from '../../lib/message.js';
import { assertMentions, messageElements } from '../../lib/send.js';
import type { schema } from './schema.js';

export async function handler(
  chat: chat_v1.Chat,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { conversationId, threadId, messageText, cards, inlineCitations, footerCitedSources } =
    args;
  if (!/^spaces\/[\w-]+$/.test(conversationId))
    throw new Error('conversationId must be spaces/{space}');
  if (
    threadId !== undefined &&
    (!/^spaces\/[\w-]+\/threads\/[\w-]+$/.test(threadId) ||
      !threadId.startsWith(`${conversationId}/threads/`))
  )
    throw new Error('threadId must identify a thread in conversationId');
  // User authorization creates text only; cards need the Developer Preview Program.
  if (cards?.length) throw new Error('cards are not supported with user authorization');
  assertMentions(messageText);
  const elements = messageElements(inlineCitations, footerCitedSources);
  // One create per call and no requestId: the published tool has no deduplication key,
  // so a repeated call sends again. The default reply option ignores the thread, and the
  // fallback option can post outside it, so a reply either lands in threadId or fails.
  const { data } = await chat.spaces.messages.create(
    forGoogle({
      parent: conversationId,
      messageReplyOption: threadId === undefined ? undefined : 'REPLY_MESSAGE_OR_FAIL',
      requestBody: forGoogle({
        text: messageText,
        markupSyntax: 'MARKUP_SYNTAX_MARKDOWN',
        thread: threadId === undefined ? undefined : { name: threadId },
        elements,
      }),
    }),
  );
  return { message: projectMessage(data) };
}
