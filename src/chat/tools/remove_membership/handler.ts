import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { emailAlias, memberSegment, membershipName } from '../../lib/membership.js';
import type { schema } from './schema.js';

export async function handler(
  chat: chat_v1.Chat,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { conversationId, memberEmail, memberId } = args;
  let member: string;
  if (memberEmail !== undefined && memberId === undefined) member = emailAlias(memberEmail);
  else if (memberId !== undefined && memberEmail === undefined) member = memberSegment(memberId);
  else throw new Error('Provide exactly one of memberEmail or memberId.');
  await chat.spaces.members.delete({ name: membershipName(conversationId, member) });
  return {};
}
