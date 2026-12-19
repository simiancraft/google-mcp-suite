import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { errorMessage } from '../../../lib/utils/error.js';
import {
  conversationCreation,
  conversationOptions,
  exactGroupChat,
  isNotFound,
  projectConversation,
  reusableConversation,
} from '../../lib/conversation.js';
import type { ChatClient } from '../../operation.js';
import type { schema } from './schema.js';

type Existing = ReturnType<typeof conversationCreation>['existing'];

/** The conversation that already holds exactly the people asked for, or undefined when none is found or none is looked for. */
async function existingConversation(chat: chat_v1.Chat, existing: Existing) {
  if (existing.kind === 'directMessage') {
    try {
      const { data } = await chat.spaces.findDirectMessage({ name: existing.name });
      return data;
    } catch (error) {
      if (isNotFound(error)) return undefined;
      throw error;
    }
  }
  if (existing.kind === 'groupChats') {
    let pageToken: string | undefined;
    do {
      // The expanded view carries the member count and history state; 30 is the largest page.
      const { data } = await chat.spaces.findGroupChats(
        forGoogle({
          users: existing.users,
          spaceView: 'SPACE_VIEW_EXPANDED',
          pageSize: 30,
          pageToken,
        }),
      );
      const match = exactGroupChat(data.spaces ?? [], existing.users.length);
      if (match) return match;
      pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);
  }
  return undefined;
}

export async function handler(
  chat: ChatClient,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const options = conversationOptions(args);
  // The account is read only once the options are valid, and before anything is looked up or set up.
  const { existing, setup, history, provenNew } = conversationCreation(
    options,
    await chat.account(),
  );
  const found = await existingConversation(chat, existing);
  if (found) return projectConversation(reusableConversation(found, history, 'found'));
  // One setup per call and no requestId: the published tool has no deduplication key, so a
  // repeated call for a named space creates another.
  const { data: created } = await chat.spaces.setup({ requestBody: setup });
  // A direct message is not provably new, even after a lookup that found none, so it is never patched.
  if (!provenNew) return projectConversation(reusableConversation(created, history, 'setUp'));
  if (history !== undefined) {
    if (!created.name) {
      throw new Error(
        'Google set up the conversation but returned no resource name for it, so its message history was left at the default. Find it with search_conversations; do not create it again.',
      );
    }
    try {
      // History is the only field written, and only here, on the conversation just set up.
      await chat.spaces.patch({
        name: created.name,
        updateMask: 'space_history_state',
        requestBody: { spaceHistoryState: history },
      });
    } catch (error) {
      throw new Error(
        `Setting message history to ${history} failed after the conversation ${created.name} was set up. It exists with its default history; do not create it again. Google said: ${errorMessage(error)}`,
        { cause: error },
      );
    }
  }
  return projectConversation(created);
}
