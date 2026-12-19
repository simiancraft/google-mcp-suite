import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { projectThread } from '../../lib/thread.js';
import type { schema } from './schema.js';

export async function handler(
  gmail: gmail_v1.Gmail,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await gmail.users.threads.untrash({ userId: 'me', id: args.threadId });
  return projectThread(data, args.threadId);
}
