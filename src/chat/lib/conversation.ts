import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { forGoogle } from '../../lib/optionality.js';
import { narrow } from '../../lib/utils/narrow.js';
import { Conversation } from '../entities/Conversation.js';
import { type ChatAccount, personKey } from './account.js';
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

const MAX_MEMBERS = 20;
const MAX_DISPLAY_NAME = 128;
const MAX_DESCRIPTION = 4096;

/** The two message history states a caller can ask for, as spaces.patch writes them. */
type HistoryState = 'HISTORY_ON' | 'HISTORY_OFF';

type ConversationCreationArgs = {
  displayName?: string | undefined;
  members?: string[] | undefined;
  description?: string | undefined;
  externalUserAllowed?: boolean | undefined;
  historyOn?: boolean | undefined;
};

/**
 * What a create_conversation call asks for, checked without knowing the
 * account: a named space when `space` is set, otherwise a direct message or
 * group chat whose kind is settled once the caller is taken out of `members`.
 */
type ConversationOptions = {
  space: { displayName: string; description: string; externalUserAllowed: boolean } | undefined;
  /**
   * One lowercased address per person, in the first spelling given; the
   * caller may still be among them.
   */
  members: string[];
  /** Undefined leaves the conversation's default history state alone. */
  history: HistoryState | undefined;
};

/**
 * What one create_conversation call does: where it looks first for a
 * conversation that already holds the same people, the spaces.setup request
 * for one that does not exist yet, and the message history asked for.
 */
type ConversationCreation = {
  /**
   * The lookup that runs before spaces.setup. A named space is always new.
   * spaces.setup itself returns an existing direct message, without saying
   * whether it was there before, so a direct message is looked up only when a
   * history state is asked for, where a different state is refused before
   * anything is set up.
   */
  existing:
    | { kind: 'none' }
    | { kind: 'directMessage'; name: string }
    | { kind: 'groupChats'; users: string[] };
  setup: chat_v1.Schema$SetUpSpaceRequest;
  history: HistoryState | undefined;
  /**
   * Whether a spaces.setup reply is a conversation this call created. True
   * for a named space and a group chat, which setup always makes. False for
   * a direct message: setup returns an existing one without saying so, and
   * one can appear between the lookup and the setup, so its history is never
   * written.
   */
  provenNew: boolean;
};

function historyState(historyOn: boolean | undefined): HistoryState | undefined {
  if (historyOn === undefined) return undefined;
  return historyOn ? 'HISTORY_ON' : 'HISTORY_OFF';
}

/**
 * The options a call gives, refused before any request when they do not fit
 * one kind of conversation. Presence decides, not truthiness: a displayName
 * that is given makes a named space and must hold 1 to 128 characters, and
 * without one a description or externalUserAllowed of any value is refused,
 * the empty string and false included.
 */
export function conversationOptions(args: ConversationCreationArgs): ConversationOptions {
  const { displayName, description, externalUserAllowed } = args;
  // One person named twice, in any spelling personKey takes as the same, is still one member.
  const people = new Map<string, string>();
  for (const email of args.members ?? []) {
    const address = emailAlias(email, 'Each members entry').toLowerCase();
    const person = personKey(address);
    if (!people.has(person)) people.set(person, address);
  }
  const members = [...people.values()];
  const history = historyState(args.historyOn);
  if (displayName === undefined) {
    if (description !== undefined || externalUserAllowed !== undefined) {
      throw new Error(
        'description and externalUserAllowed apply only to a named space: set displayName as well, or leave them out, whatever their value, to create a direct message or group chat.',
      );
    }
    if (members.length === 0) throw new Error('Provide displayName, members, or both.');
    return { space: undefined, members, history };
  }
  const nameLength = Array.from(displayName).length;
  if (nameLength === 0 || nameLength > MAX_DISPLAY_NAME) {
    throw new Error(
      `displayName must hold 1 to ${MAX_DISPLAY_NAME} characters; leave it out to create a direct message or group chat.`,
    );
  }
  if (description !== undefined && Array.from(description).length > MAX_DESCRIPTION) {
    throw new Error(`description allows at most ${MAX_DESCRIPTION} characters.`);
  }
  return {
    space: {
      displayName,
      description: description ?? '',
      externalUserAllowed: externalUserAllowed ?? false,
    },
    members,
    history,
  };
}

/**
 * The creation a call's options describe for the account that makes it. The
 * account's own address, in any spelling personKey takes as the same, is
 * taken out of the members first, so it is never counted or sent: after that,
 * at most 20 people may remain, and without a display name one makes a direct
 * message and 2 to 20 make a group chat.
 */
export function conversationCreation(
  options: ConversationOptions,
  account: ChatAccount,
): ConversationCreation {
  const { space, history } = options;
  const caller = personKey(account.email);
  const users = options.members
    .filter((email) => personKey(email) !== caller)
    .map((email) => `users/${email}`);
  if (users.length > MAX_MEMBERS) {
    throw new Error(
      `members allows at most ${MAX_MEMBERS} unique email addresses besides the account's own; add more afterwards with add_membership.`,
    );
  }
  const memberships = users.map((name) => ({ member: { name, type: 'HUMAN' } }));
  if (space) {
    return {
      existing: { kind: 'none' },
      setup: forGoogle({
        space: forGoogle({
          spaceType: 'SPACE',
          displayName: space.displayName,
          spaceDetails: space.description ? { description: space.description } : undefined,
          // Sent only when true, the default being false, and never for a consumer account:
          // Google asks it to omit the field, and its spaces admit any Chat user.
          externalUserAllowed: (space.externalUserAllowed && !account.consumer) || undefined,
        }),
        memberships: memberships.length > 0 ? memberships : undefined,
      }),
      history,
      provenNew: true,
    };
  }
  const [peer] = users;
  if (peer === undefined) {
    throw new Error(
      "members names only the account's own address; name at least one other person, or set displayName to create a named space.",
    );
  }
  if (users.length === 1) {
    return {
      existing: history === undefined ? { kind: 'none' } : { kind: 'directMessage', name: peer },
      setup: { space: { spaceType: 'DIRECT_MESSAGE', singleUserBotDm: false }, memberships },
      history,
      provenNew: false,
    };
  }
  return {
    existing: { kind: 'groupChats', users },
    setup: { space: { spaceType: 'GROUP_CHAT' }, memberships },
    history,
    provenNew: true,
  };
}

/**
 * The first group chat whose joined people are exactly the caller and the
 * given number of others. When the caller blocks, or is blocked by, some of
 * the people asked for, spaces.findGroupChats can answer with chats that
 * leave those people out, so a chat only matches when its head count shows
 * nobody is missing. The count comes with SPACE_VIEW_EXPANDED; a chat without
 * one cannot be judged and is refused instead of being skipped.
 */
export function exactGroupChat(
  spaces: chat_v1.Schema$Space[],
  others: number,
): chat_v1.Schema$Space | undefined {
  for (const space of spaces) {
    const people = space.membershipCount?.joinedDirectHumanUserCount;
    if (typeof people !== 'number') {
      throw new Error(
        'Google returned a group chat without its member count, so it cannot be told apart from one that is missing blocked people; nothing was created.',
      );
    }
    if (people === others + 1) return space;
  }
  return undefined;
}

/**
 * A conversation this call did not provably create, which it may return as
 * is: one a lookup found, or the direct message spaces.setup returned. A call
 * that names a history state is refused unless the conversation reports that
 * same state; such a conversation is never changed.
 */
export function reusableConversation(
  space: chat_v1.Schema$Space,
  history: HistoryState | undefined,
  origin: 'found' | 'setUp',
): chat_v1.Schema$Space {
  if (history !== undefined && space.spaceHistoryState !== history) {
    const reports = space.spaceHistoryState ?? 'no message history state';
    throw new Error(
      origin === 'found'
        ? `FAILED_PRECONDITION: the existing conversation ${space.name ?? '(unnamed)'} reports ${reports}, not the requested ${history}. It was not changed; omit historyOn to use it as it is.`
        : `FAILED_PRECONDITION: the direct message ${space.name ?? '(unnamed)'} reports ${reports}, not the requested ${history}. Google does not say whether a direct message it sets up is new, so this one was not changed. It exists; do not create it again, and omit historyOn to use it as it is.`,
    );
  }
  return space;
}
