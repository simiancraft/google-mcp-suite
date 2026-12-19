import { Readable } from 'node:stream';
import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { loadAttachments } from '../../lib/attachment.js';
import {
  buildMessageBytes,
  draftWithStoredBodies,
  headerMap,
  projectDraft,
} from '../../lib/message.js';
import { senderAddress } from '../../lib/profile.js';
import type { schema } from './schema.js';

export async function handler(
  gmail: gmail_v1.Gmail,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data: current } = await gmail.users.drafts.get({
    userId: 'me',
    id: args.draftId,
    format: 'full',
    fields: 'message(threadId,payload/headers)',
  });
  const headers = headerMap(current.message?.payload);
  const bytes = buildMessageBytes({
    from: await senderAddress(gmail),
    to: args.to,
    cc: args.cc,
    bcc: args.bcc,
    subject: args.subject ?? headers['subject'],
    inReplyTo: headers['in-reply-to'],
    references: headers['references'],
    body: args.body,
    htmlBody: args.htmlBody,
    attachments: await loadAttachments(args.attachments),
  });
  // The multipart upload body is a single-use stream. gaxios retries a PUT
  // (on 408, 429, 5xx, or a lost connection) by sending that consumed stream
  // again, an empty body, so a failed update surfaces instead; repeating the
  // whole operation is safe, since it rebuilds the stream.
  await gmail.users.drafts.update(
    {
      media: { mimeType: 'message/rfc822', body: Readable.from([bytes]) },
      userId: 'me',
      id: args.draftId,
      requestBody: { message: forGoogle({ threadId: current.message?.threadId ?? undefined }) },
    },
    { retry: false },
  );
  const { data } = await gmail.users.drafts.get({
    userId: 'me',
    id: args.draftId,
    format: 'full',
  });
  return projectDraft(await draftWithStoredBodies(gmail, data));
}
