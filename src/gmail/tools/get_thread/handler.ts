import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { projectMessage, projectMessageMetadata } from '../../lib/message.js';
import { projectThread } from '../../lib/thread.js';
import type { schema } from './schema.js';

export async function handler(
  gmail: gmail_v1.Gmail,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { messageFormat } = args;
  const format =
    messageFormat === 'MINIMAL' || messageFormat === 'METADATA_ONLY' ? 'metadata' : 'full';
  const { data } = await gmail.users.threads.get({
    userId: 'me',
    id: args.threadId,
    format,
  });
  return projectThread(data, args.threadId, (message) => {
    const projected =
      format === 'metadata' ? projectMessageMetadata(message) : projectMessage(message);
    const {
      id,
      sender,
      toRecipients,
      ccRecipients,
      bccRecipients,
      addressDisplayNames,
      date,
      labelIds,
      viewUrl,
    } = projected;
    const metadata = {
      id,
      sender,
      toRecipients,
      ccRecipients,
      bccRecipients,
      addressDisplayNames,
      date,
      labelIds,
      viewUrl,
    };
    if (messageFormat === 'METADATA_ONLY') return metadata;

    const minimal = { ...metadata, subject: projected.subject, snippet: projected.snippet };
    if (messageFormat === 'MINIMAL') return minimal;

    const { plaintextBody, attachmentIds, attachments, htmlBody } = projected;
    const plain = { ...minimal, plaintextBody, attachmentIds, attachments };
    return messageFormat === 'FULL_CONTENT' ? { ...plain, htmlBody } : plain;
  });
}
