import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { narrow } from '../../lib/utils/narrow.js';
import { Membership } from '../entities/Membership.js';
import { projectUser } from './message.js';

export function projectMembership(
  membership: chat_v1.Schema$Membership,
): z.infer<typeof Membership> {
  return {
    member: membership.member ? projectUser(membership.member) : undefined,
    state: narrow(membership.state, Membership.shape.state.unwrap().options),
    // REST spells concrete roles ROLE_MEMBER, ROLE_MANAGER, and ROLE_ASSISTANT_MANAGER.
    role: narrow(membership.role?.replace(/^ROLE_/, ''), Membership.shape.role.unwrap().options),
    groupId: membership.groupMember?.name ?? undefined,
  };
}

/** The conversation's resource name, refused unless it is exactly spaces/{space}. */
export function spaceName(conversationId: string): string {
  if (!/^spaces\/[\w-]+$/.test(conversationId)) {
    throw new Error('conversationId must be a conversation resource name, spaces/{space}.');
  }
  return conversationId;
}

const PHASES = ['people', 'apps'] as const;

/**
 * Where a list_memberships page resumes. The hosted tool returns people (and
 * Google Groups) first and Chat apps on the final pages, so the local token
 * carries the phase beside Google's own cursor for that phase's listing.
 */
type MembershipCursor = { phase: (typeof PHASES)[number]; cursor: string | undefined };

export function readMembershipPageToken(pageToken: string | undefined): MembershipCursor {
  if (!pageToken) return { phase: 'people', cursor: undefined };
  const split = pageToken.indexOf(':');
  const phase = narrow(pageToken.slice(0, Math.max(split, 0)), PHASES);
  if (!phase) throw new Error('pageToken must come from the previous list_memberships page.');
  return { phase, cursor: pageToken.slice(split + 1) || undefined };
}

/** The token for the page after this one, or undefined after the last app page. */
export function nextMembershipPageToken(
  phase: MembershipCursor['phase'],
  googleToken: string | null | undefined,
): string | undefined {
  if (googleToken) return `${phase}:${googleToken}`;
  return phase === 'people' ? 'apps:' : undefined;
}

/**
 * A person's email, refused unless it can stand in a resource name for {user} or {member}.
 * The refusal names the input the email came from.
 */
export function emailAlias(memberEmail: string, input = 'memberEmail'): string {
  if (!/^[^\s/?#%@]+@[^\s/?#%@]+$/.test(memberEmail)) {
    throw new Error(`${input} must be a single email address.`);
  }
  return memberEmail;
}

/** spaces/{space}/members/{member}, where {member} is a user ID or a person's email. */
export function membershipName(conversationId: string, member: string): string {
  return `${spaceName(conversationId)}/members/${member}`;
}

/**
 * The {member} segment for a users/{user} name from list_memberships. The hosted
 * users/me alias has no documented REST equivalent, and users/app is the calling
 * app, which this user-authorized service is not.
 */
export function memberSegment(memberId: string): string {
  if (memberId === 'users/me') {
    throw new Error(
      "memberId users/me is not supported: the Chat REST API documents no alias for the caller's own membership. To leave, identify yourself by memberEmail or by your users/{user} name from list_memberships.",
    );
  }
  const user = /^users\/([^\s/?#%]+)$/.exec(memberId)?.[1];
  if (!user || user === 'app') {
    throw new Error(
      'memberId must be a users/{user} name from list_memberships; users/app and groups/{group} are not supported.',
    );
  }
  return user;
}
