import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { headerMap, projectMessage, projectMessageMetadata } from '../../lib/message.js';
import type { schema } from './schema.js';

const systemLabels = new Set([
  'INBOX',
  'TRASH',
  'UNREAD',
  'STARRED',
  'IMPORTANT',
  'SENT',
  'DRAFT',
  'CHAT',
  'CATEGORY_PERSONAL',
  'CATEGORY_SOCIAL',
  'CATEGORY_PROMOTIONS',
  'CATEGORY_UPDATES',
  'CATEGORY_FORUMS',
]);

function bodyOnly(part: gmail_v1.Schema$MessagePart, depth = 0): boolean {
  if (
    depth > 100 ||
    part.filename ||
    /^attachment/i.test(headerMap(part)['content-disposition'] ?? '')
  )
    return false;
  if (part.parts?.length) {
    return (
      part.mimeType?.startsWith('multipart/') === true &&
      part.parts.every((child) => bodyOnly(child, depth + 1))
    );
  }
  return part.mimeType === 'text/plain' || part.mimeType === 'text/html';
}

const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

// Best-effort text fallback for HTML-only mail. Never load external resources.
function plainText(html: string) {
  let hidden = false;
  const text: string[] = [];
  for (const [token] of html.matchAll(/<[^<>]*>|[^<]+|</g)) {
    if (/^<(head|script|style)\b/i.test(token)) hidden = true;
    if (/^<\/(head|script|style)>/i.test(token)) hidden = false;
    if (hidden) continue;
    if (/^<\/?(br|p|div|li|tr|h[1-6])\b/i.test(token)) text.push('\n');
    else if (!token.endsWith('>') || !token.startsWith('<')) text.push(token);
  }
  return text
    .join('')
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, (match, code: string) => {
      if (!code.startsWith('#')) return entities[code.toLowerCase()] ?? match;
      const point = Number(code.slice(1).replace(/^x/i, '0x'));
      return point <= 0x10ffff ? String.fromCodePoint(point) : match;
    })
    .replace(/\n+/g, '\n')
    .trim();
}

export async function handler(
  gmail: gmail_v1.Gmail,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const view = args.messageFormat;
  const metadata = view === 'MINIMAL' || view === 'METADATA_ONLY';
  const format = metadata ? 'metadata' : view === 'RAW' ? 'raw' : 'full';
  const request = { userId: 'me', id: args.messageId };
  const { data } = await gmail.users.messages.get({ ...request, format });
  if (view === 'RAW') {
    if (!data.raw) return { id: data.id ?? '' };
    // REST raw omits the MIME tree. Check the same immutable message before exposing bytes.
    const payload =
      data.payload ?? (await gmail.users.messages.get({ ...request, format: 'full' })).data.payload;
    if (!payload || !bodyOnly(payload))
      throw new Error('RAW requires a body-only message. Use PLAIN_TEXT or FULL_CONTENT instead.');
    return { id: data.id ?? '', raw: data.raw };
  }

  const message = metadata ? projectMessageMetadata(data) : projectMessage(data);
  const timestamp = Date.parse(message.date ?? '');
  const result: z.infer<typeof schema.output> = {
    id: message.id,
    sender: message.sender?.address,
    toRecipients: message.toRecipients?.map((entry) => entry.address),
    ccRecipients: message.ccRecipients?.map((entry) => entry.address),
    bccRecipients: message.bccRecipients?.map((entry) => entry.address),
    addressDisplayNames: message.addressDisplayNames,
    date: Number.isFinite(timestamp)
      ? new Date(timestamp).toISOString().replace('.000Z', 'Z')
      : undefined,
    labelIds: message.labelIds?.filter((id) => systemLabels.has(id) || id.startsWith('Label_')),
    viewUrl: message.viewUrl,
  };
  if (view !== 'METADATA_ONLY') {
    result.subject = message.subject;
    result.snippet = message.snippet;
  }
  if (!metadata) {
    result.plaintextBody = message.plaintextBody;
    result.attachments = message.attachments;
    result.attachmentIds = message.attachmentIds;
    if (view === 'FULL_CONTENT') {
      result.htmlBody = message.htmlBody;
      result.threadId = message.threadId;
      result.historyId = message.historyId;
      result.internalDate = message.internalDate;
      result.sizeEstimate = message.sizeEstimate;
      if ('originalMessageId' in data && typeof data.originalMessageId === 'string') {
        result.originalMessageId = data.originalMessageId;
      }
    } else if (!message.plaintextBody && message.htmlBody) {
      result.plaintextBody = plainText(message.htmlBody);
    }
  }
  return result;
}
