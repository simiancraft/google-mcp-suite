import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import type { schema } from './schema.js';

export async function handler(
  chat: chat_v1.Chat,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { messageId, emoji } = args;
  if (!/^spaces\/[\w-]+\/messages\/[\w.-]+$/.test(messageId))
    throw new Error('messageId must be spaces/{space}/messages/{message}');
  // The published output documents no fields, so the created Reaction is discarded.
  await chat.spaces.messages.reactions.create({
    parent: messageId,
    requestBody: { emoji: { unicode: emoji } },
  });
  return {};
}
