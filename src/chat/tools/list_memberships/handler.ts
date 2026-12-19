import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import {
  nextMembershipPageToken,
  projectMembership,
  readMembershipPageToken,
  spaceName,
} from '../../lib/membership.js';
import type { schema } from './schema.js';

export async function handler(
  chat: chat_v1.Chat,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { conversationId, pageSize, pageToken, membershipFilter, includeGroups } = args;
  const { phase, cursor } = readMembershipPageToken(pageToken);
  const people = phase === 'people';
  const { data } = await chat.spaces.members.list(
    forGoogle({
      parent: spaceName(conversationId),
      pageSize: pageSize !== undefined && pageSize > 0 ? Math.min(pageSize, 50) : 20,
      pageToken: cursor,
      // A filter would drop Google Groups, so the people phase lists unfiltered
      // and removes Chat apps locally; the apps phase then lists only them.
      filter: people ? undefined : 'member.type = "BOT"',
      showInvited: membershipFilter === 'JOINED_AND_INVITED' ? true : undefined,
      showGroups: people && includeGroups ? true : undefined,
    }),
  );
  const memberships = [];
  const groupMemberships = [];
  for (const membership of data.memberships ?? []) {
    const { member, state, role, groupId } = projectMembership(membership);
    if (groupId !== undefined) groupMemberships.push({ groupId, state });
    else if (!people || member?.userType !== 'APP') memberships.push({ member, state, role });
  }
  return {
    memberships,
    nextPageToken: nextMembershipPageToken(phase, data.nextPageToken),
    groupMemberships: includeGroups ? groupMemberships : undefined,
  };
}
