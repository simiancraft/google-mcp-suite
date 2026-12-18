import { Readable } from 'node:stream';
import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { assertWithinCap, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { forGoogle } from '../../../lib/optionality.js';
import { foldBase64 } from '../../lib/attachment.js';
import { buildMessageBytes, plainTextToHtml, resolveReplyContext } from '../../lib/message.js';
import { senderAddress } from '../../lib/profile.js';
import type { schema } from './schema.js';

type Input = z.infer<typeof schema.input>;

function sentMessage(data: gmail_v1.Schema$Message, draft: boolean) {
  return forGoogle({
    id: data.id ?? '',
    threadId: data.threadId ?? undefined,
    viewUrl: data.id
      ? `https://mail.google.com/mail/#all/${encodeURIComponent(data.id)}`
      : undefined,
    labelIds: draft ? (data.labelIds ?? undefined) : undefined,
  });
}

function inlineImages({ htmlBody, attachments }: Input) {
  return htmlBody?.replace(/<img\b(?:[^"'>]|"[^"]*"|'[^']*')*>/gi, (tag) => {
    const attributes = /\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    for (const [, name, doubleQuoted, singleQuoted, unquoted] of tag.matchAll(attributes)) {
      if (name?.toLowerCase() === 'src') {
        const match = /^cid:att(0|[1-9]\d*)$/i.exec(doubleQuoted ?? singleQuoted ?? unquoted ?? '');
        return match && attachments?.[Number(match[1])]?.inline ? tag : '';
      }
    }
    return '';
  });
}

export async function handler(
  gmail: gmail_v1.Gmail,
  args: Input,
): Promise<z.infer<typeof schema.output>> {
  if (args.draftId) {
    const { data } = await gmail.users.drafts.send({
      userId: 'me',
      requestBody: { id: args.draftId },
    });
    return sentMessage(data, true);
  }

  return sendNewMessage(gmail, args);
}

export async function sendNewMessage(
  gmail: gmail_v1.Gmail,
  args: Omit<Input, 'draftId'>,
  context?: { threadId: string; inReplyTo: string; references: string },
) {
  const files = args.attachments ?? [];
  assertWithinCap(
    files.reduce((sum, file) => sum + Buffer.byteLength(file.content, 'base64'), 0),
    {
      limit: MAX_DOWNLOAD_BYTES,
      subject: 'Combined attachment size',
      action: 'message attachments',
    },
  );

  const { threadId, inReplyTo } =
    context ?? (await resolveReplyContext(gmail, args.replyToMessageId));
  const from =
    args.replyThreadId && !args.includeSignature ? undefined : await senderAddress(gmail);
  let htmlBody = inlineImages(args);
  if (args.includeSignature && from !== undefined) {
    const { data } = await gmail.users.settings.sendAs.get({ userId: 'me', sendAsEmail: from });
    if (data.signature) {
      htmlBody = `${htmlBody ?? plainTextToHtml(args.body ?? '')}<br>${data.signature}`;
    }
  }

  const bytes = buildMessageBytes({
    from,
    to: args.to ?? [],
    cc: args.cc,
    bcc: args.bcc,
    subject: args.subject,
    body: args.body,
    htmlBody,
    inReplyTo,
    references: context?.references,
    attachments: files.map((file) => ({
      filename: file.filename ?? '',
      contentType: file.mimeType,
      data: foldBase64(file.content),
      inline: file.inline,
    })),
  });
  const { data } = await gmail.users.messages.send({
    userId: 'me',
    requestBody: forGoogle({ threadId: args.replyThreadId ?? threadId }),
    media: { mimeType: 'message/rfc822', body: Readable.from([bytes]) },
  });
  return sentMessage(data, false);
}
