import { Readable } from 'node:stream';
import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { inlineImages, mimeAttachments } from '../../lib/attachment.js';
import { buildMessageBytes, headerMap, projectDraft, readStoredBodies } from '../../lib/message.js';
import { senderAddress } from '../../lib/profile.js';
import { handler as getDraft } from '../get_draft/handler.js';
import type { schema } from './schema.js';

// A text file must never become the replacement body when files are dropped.
// A stored body read for this update is not a file, wherever it sits: the
// parts that hold it stay, and inside a file nothing else does.
function withoutFiles(
  part: gmail_v1.Schema$MessagePart,
  holders?: ReadonlySet<gmail_v1.Schema$MessagePart>,
  inFile = false,
  depth = 0,
): gmail_v1.Schema$MessagePart {
  const file =
    inFile ||
    !!part.filename ||
    !!part.body?.attachmentId ||
    /^\s*attachment/i.test(headerMap(part)['content-disposition'] ?? '');
  if (depth > 100 || (file && !holders?.has(part))) return {};
  if (!part.parts) return part;
  return {
    ...part,
    parts: part.parts.map((child) => withoutFiles(child, holders, file, depth + 1)),
  };
}

export async function handler(
  gmail: gmail_v1.Gmail,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { draftId } = args;
  const attachments = mimeAttachments(args.attachments);
  const target = { userId: 'me', id: draftId };
  const { data } = await gmail.users.drafts.get({ ...target, format: 'full' });
  const preserve = !args.body && !args.htmlBody;
  // A kept body may be stored apart from the payload. Read it before files are dropped.
  const read = preserve && data.message ? await readStoredBodies(gmail, data.message) : undefined;
  const payload = (read?.message ?? data.message)?.payload;
  if (!payload) throw new Error('Missing draft message payload');
  const headers = headerMap(payload);
  const current = projectDraft({ message: { payload: withoutFiles(payload, read?.holders) } });
  // Drive links live in the body. Keep them in place, never promote links
  // from quoted history into the active text or the attachment list.
  const bytes = buildMessageBytes({
    generateHtml: false,
    attachments,
    from: await senderAddress(gmail),
    to: args.to?.length ? args.to : (current.toRecipients?.map((entry) => entry.address) ?? []),
    cc: args.cc?.length ? args.cc : current.ccRecipients?.map((entry) => entry.address),
    bcc: args.bcc?.length ? args.bcc : current.bccRecipients?.map((entry) => entry.address),
    subject: args.subject || current.subject,
    inReplyTo: headers['in-reply-to'],
    references: headers['references'],
    body: preserve ? current.plaintextBody : args.body || undefined,
    htmlBody: inlineImages(
      preserve ? current.htmlBody : args.htmlBody || undefined,
      args.attachments,
    ),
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
