import { Readable } from 'node:stream';
import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { forGoogle } from '../../../lib/optionality.js';
import { loadAttachments } from '../../lib/attachment.js';
import {
  buildMessageBytes,
  plainTextToHtml,
  projectDraft,
  resolveReplyContext,
} from '../../lib/message.js';
import { senderAddress } from '../../lib/profile.js';
import type { schema } from './schema.js';

export async function handler(
  gmail: gmail_v1.Gmail,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { threadId, inReplyTo } = await resolveReplyContext(gmail, args.replyToMessageId);

  const from = await senderAddress(gmail);
  let htmlBody = args.htmlBody;
  if (args.includeSignature) {
    const { data } = await gmail.users.settings.sendAs.get({ userId: 'me', sendAsEmail: from });
    if (data.signature) {
      const html = htmlBody ?? plainTextToHtml(args.body ?? '');
      htmlBody = html ? `${html}<br>${data.signature}` : data.signature;
    }
  }

  const bytes = buildMessageBytes({
    from,
    to: args.to,
    cc: args.cc,
    bcc: args.bcc,
    subject: args.subject,
    body: args.body,
    htmlBody,
    inReplyTo,
    attachments: await loadAttachments(args.attachments, MAX_DOWNLOAD_BYTES),
  });

  const created = await gmail.users.drafts.create({
    media: { mimeType: 'message/rfc822', body: Readable.from([bytes]) },
    userId: 'me',
    requestBody: { message: forGoogle({ threadId }) },
  });

  const draft = created.data;
  if (draft.id && !draft.message?.threadId) {
    const { data } = await gmail.users.drafts.get({
      userId: 'me',
      id: draft.id,
      format: 'metadata',
    });
    return projectDraft(data, 'created');
  }
  return projectDraft(draft, 'created');
}
