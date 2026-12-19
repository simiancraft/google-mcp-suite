import { z } from 'zod';
import { ChatMessage } from '../../entities/ChatMessage.js';
import { Citation } from '../../entities/Citation.js';
import { CitedSource } from '../../entities/CitedSource.js';

export const schema = {
  input: z.strictObject({
    conversationId: z.string().describe('Conversation resource name spaces/{space} to send to.'),
    threadId: z
      .string()
      .optional()
      .describe(
        'Thread spaces/{space}/threads/{thread} in conversationId to reply in. Omit to start a new thread.',
      ),
    messageText: z
      .string()
      .min(1)
      .describe(
        'Message body in Markdown. Mention a user with a chat-user tag carrying data-user="users/{user}" or data-email, at most 10 per message and never all users (@all or users/all). Cite text with a chat-citation tag whose data-id matches an inlineCitations id.',
      ),
    cards: z
      .array(z.record(z.string(), z.unknown()))
      .optional()
      .describe(
        'Cards in the Google Chat card format. Not available with user authorization; a nonempty list is refused before anything is sent.',
      ),
    inlineCitations: z
      .array(Citation)
      .optional()
      .describe(
        'Inline citations referenced from messageText, at most 20. Unreferenced citations are ignored.',
      ),
    footerCitedSources: z
      .array(CitedSource)
      .optional()
      .describe(
        'Sources shown as reference cards below the message. At most 50 sources in total across inline citations and the footer.',
      ),
  }),
  output: z.object({
    message: ChatMessage.describe('The message that was sent.'),
  }),
};
