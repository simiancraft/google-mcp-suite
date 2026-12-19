import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import {
  precedesReadState,
  READ_STATE_MASK,
  requestedInstant,
  spaceReadStateName,
  threadReadStateName,
} from '../../lib/read-state.js';
import type { schema } from './schema.js';

const EXACTLY_ONE = 'Provide exactly one of conversationId or threadId.';

export async function handler(
  chat: chat_v1.Chat,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { lastReadTime, conversationId, threadId } = args;
  const requested = requestedInstant(lastReadTime);
  // The published output documents no fields, so both read states are discarded.
  if (conversationId !== undefined) {
    if (threadId !== undefined) throw new Error(EXACTLY_ONE);
    const name = spaceReadStateName(conversationId);
    const { data } = await chat.users.spaces.getSpaceReadState({ name });
    if (precedesReadState(requested, data)) {
      await chat.users.spaces.updateSpaceReadState({
        name,
        updateMask: READ_STATE_MASK,
        requestBody: { lastReadTime },
      });
    }
    return {};
  }
  if (threadId === undefined) throw new Error(EXACTLY_ONE);
  const name = threadReadStateName(threadId);
  if (requested.seconds < 0) {
    throw new Error(
      'lastReadTime before 1970-01-01T00:00:00Z is not supported for a thread: Google rejects it for the thread read state.',
    );
  }
  const { data } = await chat.users.spaces.threads.getThreadReadState({ name });
  if (precedesReadState(requested, data)) {
    await chat.users.spaces.threads.updateThreadReadState({
      name,
      updateMask: READ_STATE_MASK,
      requestBody: { lastReadTime },
    });
  }
  return {};
}
