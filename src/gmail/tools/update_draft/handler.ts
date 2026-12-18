import { Readable } from 'node:stream';
import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { assertWithinCap } from '../../../lib/limits.js';
import { forGoogle } from '../../../lib/optionality.js';
import { MAX_MESSAGE_BYTES } from '../../lib/limits.js';
import { buildMessageBytes, headerMap, projectDraft } from '../../lib/message.js';
import { senderAddress } from '../../lib/profile.js';
import { encodeQuotedPrintable } from '../../lib/quoted-printable.js';
import { handler as getDraft } from '../get_draft/handler.js';
import type { schema } from './schema.js';

// A text file must never become the replacement body when files are dropped.
function withoutFiles(part: gmail_v1.Schema$MessagePart, depth = 0): gmail_v1.Schema$MessagePart {
  if (
    depth > 100 ||
    part.filename ||
    part.body?.attachmentId ||
    /^\s*attachment/i.test(headerMap(part)['content-disposition'] ?? '')
  )
    return {};
  if (!part.parts) return part;
  return { ...part, parts: part.parts.map((child) => withoutFiles(child, depth + 1)) };
}

function replacementBytes(message: Parameters<typeof buildMessageBytes>[0]) {
  if (!message.body || message.htmlBody) return buildMessageBytes(message);
  // With both bodies absent the builder emits an empty quoted-printable
  // text/plain part. Fill it directly to avoid generating an HTML alternative.
  const headers = buildMessageBytes({ ...message, body: undefined });
  const content = Buffer.from(encodeQuotedPrintable(message.body));
  assertWithinCap(headers.length + content.length, {
    limit: MAX_MESSAGE_BYTES,
    subject: 'The encoded message',
    action: 'compose uploads',
  });
  return Buffer.concat([headers, content]);
}

export async function handler(
  gmail: gmail_v1.Gmail,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { draftId } = args;
  const target = { userId: 'me', id: draftId };
  const { data } = await gmail.users.drafts.get({ ...target, format: 'full' });
  const payload = data.message?.payload;
  if (!payload) throw new Error('Missing draft message payload');
  const headers = headerMap(payload);
  const current = projectDraft({ message: { payload: withoutFiles(payload) } });
  const preserve = !args.body && !args.htmlBody;
  // Drive links live in the body. Keep them in place, never promote links
  // from quoted history into the active text or the attachment list.
  const bytes = replacementBytes({
    from: await senderAddress(gmail),
    to: args.to?.length ? args.to : (current.toRecipients?.map((entry) => entry.address) ?? []),
    cc: args.cc?.length ? args.cc : current.ccRecipients?.map((entry) => entry.address),
    bcc: args.bcc?.length ? args.bcc : current.bccRecipients?.map((entry) => entry.address),
    subject: args.subject || current.subject,
    inReplyTo: headers['in-reply-to'],
    references: headers['references'],
    body: preserve ? current.plaintextBody : args.body || undefined,
    htmlBody: preserve ? current.htmlBody : args.htmlBody || undefined,
  });
  // A failed PUT consumes the stream. Never replay it.
  await gmail.users.drafts.update(
    {
      ...target,
      media: { mimeType: 'message/rfc822', body: Readable.from([bytes]) },
      requestBody: { message: forGoogle({ threadId: data.message?.threadId ?? undefined }) },
    },
    { retry: false },
  );
  return getDraft(gmail, { draftId, messageFormat: 'FULL_CONTENT' });
}
