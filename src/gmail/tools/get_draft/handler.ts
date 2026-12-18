import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { headerMap, projectDraft, projectMessageMetadata } from '../../lib/message.js';
import type { schema } from './schema.js';

function bodyOnly(part: gmail_v1.Schema$MessagePart, root = true): boolean {
  if (
    part.filename ||
    part.body?.attachmentId ||
    /^attachment/i.test(headerMap(part)['content-disposition'] ?? '')
  ) {
    return false;
  }
  if (root && part.mimeType === 'multipart/alternative') {
    return !!part.parts?.length && part.parts.every((child) => bodyOnly(child, false));
  }
  return !part.parts?.length && (part.mimeType === 'text/plain' || part.mimeType === 'text/html');
}

function htmlText(html: string): string {
  const entities = new Map(
    Object.entries({
      amp: '&',
      lt: '<',
      gt: '>',
      quot: '"',
      apos: "'",
      nbsp: ' ',
    }),
  );
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(?:br\b|\/(?:p|div|li)\b)[^>]*>/gi, '\n')
    .replace(/<[^<>]*>/g, '')
    .replace(/&(\w+|#\d+|#x[\da-f]+);/gi, (match, key: string) => {
      if (!key.startsWith('#')) return entities.get(key) ?? match;
      const point = Number(key.slice(1).replace(/^x/i, '0x'));
      return point <= 0x10ffff ? String.fromCodePoint(point) : match;
    })
    .trim();
}

export async function handler(
  gmail: gmail_v1.Gmail,
  { draftId, messageFormat }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const params = { userId: 'me', id: draftId };
  const reduced = messageFormat === 'MINIMAL' || messageFormat === 'METADATA_ONLY';
  const format = reduced ? 'metadata' : messageFormat === 'RAW' ? 'raw' : 'full';
  const { data } = await gmail.users.drafts.get({ ...params, format });
  const message = data.message;
  const ids = forGoogle({
    id: data.id ?? draftId,
    messageId: message?.id ?? undefined,
    threadId: message?.threadId ?? undefined,
    viewUrl: message?.id
      ? `https://mail.google.com/mail/#drafts?compose=${encodeURIComponent(message.id)}`
      : undefined,
  });
  if (format === 'raw') {
    if (!message?.raw) return ids;
    // REST raw omits the MIME tree. Check the same draft revision before exposing its bytes.
    const { data: full } = await gmail.users.drafts.get({ ...params, format: 'full' });
    if (
      full.message?.id !== message.id ||
      !full.message?.payload ||
      !bodyOnly(full.message.payload)
    ) {
      throw new Error(
        'INVALID_ARGUMENT: RAW requires a simple body-only draft. Use PLAIN_TEXT or FULL_CONTENT.',
      );
    }
    return { ...ids, raw: Buffer.from(message.raw, 'base64url').toString('utf8') };
  }

  const metadata = projectMessageMetadata(message ?? {});
  const timestamp = Date.parse(metadata.date ?? '');
  const result = forGoogle({
    ...ids,
    sender: metadata.sender?.address,
    toRecipients: metadata.toRecipients?.map((entry) => entry.address),
    ccRecipients: metadata.ccRecipients?.map((entry) => entry.address),
    bccRecipients: metadata.bccRecipients?.map((entry) => entry.address),
    date: Number.isFinite(timestamp)
      ? new Date(timestamp).toISOString().replace('.000Z', 'Z')
      : undefined,
    labelIds: metadata.labelIds,
    subject: messageFormat === 'METADATA_ONLY' ? undefined : metadata.subject,
    snippet: messageFormat === 'METADATA_ONLY' ? undefined : metadata.snippet,
  });
  if (reduced) return result;

  const { plaintextBody, htmlBody } = projectDraft(data);
  if (messageFormat === 'FULL_CONTENT') return forGoogle({ ...result, plaintextBody, htmlBody });
  return forGoogle({ ...result, plaintextBody: plaintextBody ?? (htmlBody && htmlText(htmlBody)) });
}
