import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { emailAlias, projectMembership, spaceName } from '../../lib/membership.js';
import type { schema } from './schema.js';

export async function handler(
  chat: chat_v1.Chat,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { conversationId, memberEmail, groupEmail } = args;
  if ((memberEmail === undefined) === (groupEmail === undefined)) {
    throw new Error('Provide exactly one of memberEmail or groupEmail.');
  }
  if (memberEmail === undefined) {
    throw new Error(
      'groupEmail is not supported: the Chat REST API adds a Google Group only by its groups/{group} name, and resolving a group email needs Cloud Identity access this server does not hold.',
    );
  }
  const { data } = await chat.spaces.members.create({
    parent: spaceName(conversationId),
    requestBody: { member: { name: `users/${emailAlias(memberEmail)}`, type: 'HUMAN' } },
  });
  return projectMembership(data);
}
