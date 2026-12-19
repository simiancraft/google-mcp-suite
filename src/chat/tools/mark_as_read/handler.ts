import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import {
  failedReadStates,
  LATEST_INSTANT,
  newestThreadMessage,
  READ_STATE_MASK,
  spaceReadStateName,
  threadReadStateName,
} from '../../lib/read-state.js';
import type { schema } from './schema.js';

export async function handler(
  chat: chat_v1.Chat,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { conversationIds = [], threadIds = [] } = args;
  if (conversationIds.length + threadIds.length === 0) {
    throw new Error('Provide at least one conversationIds or threadIds entry.');
  }
  return {
    failedConversationReadStates: await failedReadStates(conversationIds, async (id) => {
      await chat.users.spaces.updateSpaceReadState({
        name: spaceReadStateName(id),
        updateMask: READ_STATE_MASK,
        requestBody: { lastReadTime: LATEST_INSTANT },
      });
    }),
    failedThreadReadStates: await failedReadStates(threadIds, async (id) => {
      const name = threadReadStateName(id);
      // The thread update clamps a future time to the request time, not to the
      // newest message, so the boundary is read from the thread itself.
      const { data } = await chat.spaces.messages.list(newestThreadMessage(id));
      const lastReadTime = data.messages?.[0]?.createTime;
      if (!lastReadTime) {
        throw new Error(
          'Google returned no newest message for the thread, so its read boundary is unknown; nothing was written.',
        );
      }
      await chat.users.spaces.threads.updateThreadReadState({
        name,
        updateMask: READ_STATE_MASK,
        requestBody: { lastReadTime },
      });
    }),
  };
}
