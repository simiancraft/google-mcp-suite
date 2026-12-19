import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { emailAlias, membershipName, projectMembership } from '../../lib/membership.js';
import type { schema } from './schema.js';

export async function handler(
  chat: chat_v1.Chat,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { conversationId, memberEmail, role } = args;
  // Only the read documents the email alias; the write takes the canonical name it returns.
  const { data: current } = await chat.spaces.members.get({
    name: membershipName(conversationId, emailAlias(memberEmail)),
  });
  if (!current.name?.startsWith(`${conversationId}/members/`)) {
    throw new Error(
      'Google returned no membership in conversationId for memberEmail; no role was changed.',
    );
  }
  const { data } = await chat.spaces.members.patch({
    name: current.name,
    updateMask: 'role',
    requestBody: { role: `ROLE_${role}` },
  });
  return projectMembership(data);
}
