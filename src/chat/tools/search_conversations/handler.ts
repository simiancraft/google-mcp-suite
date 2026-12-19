import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import {
  conversationSearch,
  isNotFound,
  joinedHumanEmails,
  matchesSpaceName,
  projectConversation,
} from '../../lib/conversation.js';
import type { schema } from './schema.js';

/** The direct message with one person, or undefined when Google reports that none exists. */
async function directMessage(chat: chat_v1.Chat, name: string) {
  try {
    const { data } = await chat.spaces.findDirectMessage({ name });
    return data;
  } catch (error) {
    if (isNotFound(error)) return undefined;
    throw error;
  }
}

/** Whether every peer is a joined person in the space, reading membership pages only until all are seen. */
async function holdsEveryPeer(chat: chat_v1.Chat, parent: string, peers: string[]) {
  const missing = new Set(peers);
  let pageToken: string | undefined;
  do {
    const { data } = await chat.spaces.members.list(
      forGoogle({ parent, pageSize: 1000, pageToken, filter: 'member.type = "HUMAN"' }),
    );
    for (const email of joinedHumanEmails(data.memberships ?? [])) missing.delete(email);
    pageToken = data.nextPageToken ?? undefined;
  } while (missing.size > 0 && pageToken);
  return missing.size === 0;
}

export async function handler(
  chat: chat_v1.Chat,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { spaceNameQuery, pageSize, pageToken } = args;
  const search = conversationSearch(args);
  if (search.kind === 'directMessage') {
    const space = await directMessage(chat, search.name);
    const found = space !== undefined && matchesSpaceName(space.displayName, spaceNameQuery);
    return { conversations: found ? [projectConversation(space)] : [] };
  }
  const groupChats = search.kind === 'groupChats';
  const { data } = await chat.spaces.list(
    forGoogle({
      filter: `spaceType = "${groupChats ? 'GROUP_CHAT' : 'SPACE'}"`,
      pageSize: Math.min(pageSize || 20, 1000),
      pageToken,
    }),
  );
  const conversations = [];
  for (const space of data.spaces ?? []) {
    // The name filter and the membership check commute, so the name goes first: it costs no read.
    if (!matchesSpaceName(space.displayName, spaceNameQuery)) continue;
    if (groupChats && !(space.name && (await holdsEveryPeer(chat, space.name, search.peers)))) {
      continue;
    }
    conversations.push(projectConversation(space));
  }
  // Google's token is returned as is, so a page the filters emptied still continues.
  return { conversations, nextPageToken: data.nextPageToken || undefined };
}
