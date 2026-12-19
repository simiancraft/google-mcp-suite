import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { addresses, headerMap, projectMessageMetadata } from '../../lib/message.js';
import { senderAddress } from '../../lib/profile.js';
import { sendNewMessage } from '../send_message/handler.js';
import type { schema } from './schema.js';

export async function handler(
  gmail: gmail_v1.Gmail,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await gmail.users.messages.get({
    userId: 'me',
    id: args.messageId,
    format: 'metadata',
    metadataHeaders: ['Message-ID', 'References', 'Subject', 'Reply-To', 'From', 'To', 'Cc'],
  });
  const headers = headerMap(data.payload);
  const inReplyTo = headers['message-id'];
  if (!data.threadId || !inReplyTo) {
    throw new Error('Cannot thread a reply without the original thread ID and Message-ID.');
  }

  const original = projectMessageMetadata(data);
  const recipients = addresses(headers['reply-to'] ?? headers['from']);
  const to = args.to ?? [];
  const cc = args.cc ?? [];
  if (args.replyAll) {
    const me = await senderAddress(gmail);
    const seen = new Set([me, ...to, ...cc, ...(args.bcc ?? [])].map((a) => a.toLowerCase()));
    function include(target: string[], recipients: typeof original.toRecipients) {
      for (const { address } of recipients ?? []) {
        if (!seen.has(address.toLowerCase())) {
          seen.add(address.toLowerCase());
          target.push(address);
        }
      }
    }
    if (!args.to) {
      include(to, recipients);
      include(to, original.toRecipients);
    }
    if (!args.cc) include(cc, original.ccRecipients);
  } else if (!args.to) {
    for (const { address } of recipients) to.push(address);
  }
  if (!(to.length || cc.length || args.bcc?.length)) {
    throw new Error('No recipients for reply. Supply a recipient address.');
  }

  return sendNewMessage(
    gmail,
    { ...args, to, cc, subject: original.subject },
    {
      threadId: data.threadId,
      inReplyTo,
      references: [headers['references'], inReplyTo].filter(Boolean).join(' '),
    },
  );
}
