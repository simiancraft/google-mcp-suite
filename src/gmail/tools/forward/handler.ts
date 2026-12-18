import { Readable } from 'node:stream';
import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { assertWithinCap, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { forGoogle } from '../../../lib/optionality.js';
import { foldBase64, type MimeAttachment } from '../../lib/attachment.js';
import { buildForwardBytes } from '../../lib/forward.js';
import { plainTextToHtml } from '../../lib/message.js';
import { senderAddress } from '../../lib/profile.js';
import type { schema } from './schema.js';

type Input = z.infer<typeof schema.input>;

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

async function forwardAttachments(
  gmail: gmail_v1.Gmail,
  args: Input,
  original: gmail_v1.Schema$Message,
) {
  const files: MimeAttachment[] = [];
  let total = 0;
  const cap = {
    limit: MAX_DOWNLOAD_BYTES,
    subject: 'Combined attachment size',
    action: 'message attachments',
  };
  function add(filename: string, contentType: string, content: string, inline = false) {
    total += Buffer.byteLength(content, 'base64');
    assertWithinCap(total, cap);
    files.push({ filename, contentType, data: foldBase64(content), inline });
  }
  // Keep new files first so cid:attN indexes the caller's attachments.
  for (const file of args.attachments ?? []) {
    add(file.filename ?? '', file.mimeType, file.content, file.inline);
  }
  const parts = original.payload ? [original.payload] : [];
  for (const part of parts) {
    parts.push(...(part.parts ?? []));
    const id = part.body?.attachmentId;
    if (!id && !part.filename) continue;
    assertWithinCap(total + (part.body?.size ?? 0), cap);
    const content = id
      ? (
          await gmail.users.messages.attachments.get({
            userId: 'me',
            messageId: args.messageId,
            id,
          })
        ).data.data
      : part.body?.data;
    if (content == null) throw new Error('Missing original attachment content.');
    add(
      part.filename ?? '',
      part.mimeType ?? 'application/octet-stream',
      Buffer.from(content, 'base64url').toString('base64'),
    );
  }
  return files;
}

export async function handler(
  gmail: gmail_v1.Gmail,
  args: Input,
): Promise<z.infer<typeof schema.output>> {
  if (!(args.to?.length || args.cc?.length || args.bcc?.length)) {
    throw new Error('Supply a recipient address for the forward.');
  }
  const { data: original } = await gmail.users.messages.get({
    userId: 'me',
    id: args.messageId,
    format: 'full',
  });
  const attachments = await forwardAttachments(gmail, args, original);
  const from = await senderAddress(gmail);
  let htmlBody = inlineImages(args);
  if (args.includeSignature) {
    const { data } = await gmail.users.settings.sendAs.get({ userId: 'me', sendAsEmail: from });
    if (data.signature) {
      htmlBody = `${htmlBody ?? plainTextToHtml(args.forwardText ?? '')}<br>${data.signature}`;
    }
  }
  const bytes = buildForwardBytes({ ...args, original, from, htmlBody, attachments });
  const { data } = await gmail.users.messages.send({
    userId: 'me',
    requestBody: {},
    media: { mimeType: 'message/rfc822', body: Readable.from([bytes]) },
  });
  return forGoogle({
    id: data.id ?? '',
    threadId: data.threadId ?? undefined,
    originalMessageId: args.messageId,
    viewUrl: data.id
      ? `https://mail.google.com/mail/#all/${encodeURIComponent(data.id)}`
      : undefined,
  });
}
