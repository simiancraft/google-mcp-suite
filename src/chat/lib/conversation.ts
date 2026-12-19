import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { narrow } from '../../lib/utils/narrow.js';
import { Conversation } from '../entities/Conversation.js';
import { emailAlias } from './membership.js';

export function projectConversation(space: chat_v1.Schema$Space): z.infer<typeof Conversation> {
  return {
    conversationId: space.name ?? undefined,
    displayName: space.displayName ?? undefined,
    // REST calls a named space SPACE; the hosted toolset calls it NAMED_SPACE.
    conversationType: narrow(
      space.spaceType === 'SPACE' ? 'NAMED_SPACE' : space.spaceType,
      Conversation.shape.conversationType.unwrap().options,
    ),
    lastActiveTimestamp: space.lastActiveTime ?? undefined,
  };
}

/** Whether the query is a case-insensitive substring of the display name; an empty query matches every name. */
export function matchesSpaceName(
  displayName: string | null | undefined,
  spaceNameQuery: string | undefined,
): boolean {
  if (!spaceNameQuery) return true;
  return (displayName ?? '').toLowerCase().includes(spaceNameQuery.toLowerCase());
}

/**
 * Which joined conversations a search_conversations call looks through: named
 * spaces by default, the one direct message with a single participant, or group
 * chats that hold every one of several participants.
 */
type ConversationSearch =
  | { kind: 'namedSpaces' }
  | { kind: 'directMessage'; name: string }
  | { kind: 'groupChats'; peers: string[] };

type ConversationSearchArgs = {
  pageToken?: string | undefined;
  participants?: string[] | undefined;
  discoverableSpaces?: boolean | undefined;
  pendingInvites?: boolean | undefined;
};

/**
 * The search a call asks for, refused when it names a mode the user-authorized
 * REST API cannot answer exactly. Neither unsupported mode falls back to a
 * broader listing (spaces.search, or administrator access).
 */
export function conversationSearch(args: ConversationSearchArgs): ConversationSearch {
  const { pageToken, discoverableSpaces, pendingInvites } = args;
  // Emails are case-insensitive, so one person named twice is still one peer.
  const peers = [
    ...new Set(
      (args.participants ?? []).map((email) =>
        emailAlias(email, 'Each participants entry').toLowerCase(),
      ),
    ),
  ];
  if (discoverableSpaces && pendingInvites) {
    throw new Error('discoverableSpaces and pendingInvites are mutually exclusive.');
  }
  if ((discoverableSpaces || pendingInvites) && peers.length > 0) {
    throw new Error(
      `${discoverableSpaces ? 'discoverableSpaces' : 'pendingInvites'} and participants are mutually exclusive.`,
    );
  }
  if (discoverableSpaces) {
    throw new Error(
      'discoverableSpaces is not supported: the Chat REST API gives a user no listing of organization spaces they have not joined. Omit it to search the conversations the account has joined.',
    );
  }
  if (pendingInvites) {
    throw new Error(
      "pendingInvites is not supported: the Chat REST API has no listing of the caller's pending invitations. Omit it to search the conversations the account has joined.",
    );
  }
  const [peer] = peers;
  if (peer === undefined) return { kind: 'namedSpaces' };
  if (peers.length > 1) return { kind: 'groupChats', peers };
  if (pageToken) {
    throw new Error(
      'pageToken is not valid with a single participant: a direct message lookup has one page.',
    );
  }
  return { kind: 'directMessage', name: `users/${peer}` };
}

/**
 * The lowercased emails of the joined people on one page of memberships.
 * Invited members, Chat apps, Google Groups, and people whose email Google
 * does not show to the caller are left out.
 */
export function joinedHumanEmails(memberships: chat_v1.Schema$Membership[]): string[] {
  const emails = [];
  for (const { member, state } of memberships) {
    if (state === 'JOINED' && member?.type === 'HUMAN' && member.email) {
      emails.push(member.email.toLowerCase());
    }
  }
  return emails;
}

/** Whether a Google client error is HTTP 404, how spaces.findDirectMessage reports that no direct message exists. */
export function isNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const status =
    (error as { status?: unknown }).status ??
    (error as { response?: { status?: unknown } }).response?.status;
  return status === 404;
}
