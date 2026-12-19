import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import type { schema } from './schema.js';

export async function handler(
  gmail: gmail_v1.Gmail,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await gmail.users.messages.modify({
    userId: 'me',
    id: args.messageId,
    requestBody: forGoogle({ addLabelIds: args.addLabelIds, removeLabelIds: args.removeLabelIds }),
  });
  return { messageId: data.id ?? args.messageId, labelIds: data.labelIds ?? [] };
}
