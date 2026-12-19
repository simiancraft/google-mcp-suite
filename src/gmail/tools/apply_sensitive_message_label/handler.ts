import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { applySensitiveLabel } from '../../lib/apply-sensitive-label.js';
import type { schema } from './schema.js';

export async function handler(
  gmail: gmail_v1.Gmail,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  return applySensitiveLabel(gmail.users.messages, args.messageId, args.labelOption);
}
