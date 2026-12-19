import type { gmail_v1 } from '@googleapis/gmail';
import addressparser from 'addressparser';
import { createMimeMessage } from 'mail-mime-builder';
import { assertWithinCap, MAX_DOWNLOAD_BYTES } from '../../lib/limits.js';
import type { Optional } from '../../lib/optionality.js';
import type { Draft } from '../entities/Draft.js';
import type { EmailAddress } from '../entities/EmailAddress.js';
import type { Message } from '../entities/Message.js';
import type { MimeAttachment } from './attachment.js';
import { headerParamSafe, stripBreaks } from './headers.js';
import { MAX_MESSAGE_BYTES } from './limits.js';
import { encodeQuotedPrintable } from './quoted-printable.js';

/**
 * Lowercased header name -> value, from a message payload. Null-prototype: a
 * sender controls header names, and `__proto__` must land as plain data, not a
 * prototype write.
 */
export function headerMap(payload?: gmail_v1.Schema$MessagePart): Record<string, string> {
  const map: Record<string, string> = Object.create(null);
  for (const header of payload?.headers ?? []) {
    if (header.name && header.value) {
      map[header.name.toLowerCase()] = header.value;
    }
  }
  return map;
}

// addressparser's address node: `name` is always a string ('' when absent), and
// a node may instead be a `group` of members. Distinct from our entity
// EmailAddress (../entities/EmailAddress), whose `name` is optional.
type ParsedAddress = ReturnType<typeof addressparser>[number];

// Bounds against hostile inbound mail; a sender controls header text and MIME
// structure. Best-effort: cap the work and project what fits rather than block
// the server (addressparser is O(n^2) in entry count) or overflow the stack on a
// deeply nested tree. A header longer than this, or nesting deeper, is not
// legitimate mail to act on. (A deep RFC 5322 group can still overflow inside
// addressparser before we see it; that surfaces as a server-caught per-call
// error, not a crash.)
const MAX_HEADER_LENGTH = 100_000;
const MAX_DEPTH = 100;

/**
 * Parse an address-list header into structured addresses (display name + bare
 * address). RFC 5322 tokenization (quoted display names, escaped commas, group
 * syntax) is deferred to addressparser; a naive `.split(',')` mis-parses
 * `"Doe, John" <j@x.com>` into two broken tokens. Group syntax is flattened to
 * its member addresses; a name is included only when the header carried one.
 */
export function addresses(value?: string): EmailAddress[] {
  if (!value) {
    return [];
  }
  const bounded = value.length > MAX_HEADER_LENGTH ? value.slice(0, MAX_HEADER_LENGTH) : value;
  const out: EmailAddress[] = [];
  const collect = (entries: ParsedAddress[], depth: number): void => {
    if (depth > MAX_DEPTH) {
      return;
    }
    for (const entry of entries) {
      if (entry.group) {
        collect(entry.group, depth + 1);
      } else if (entry.address) {
        // addressparser yields name:'' (not undefined) for nameless addresses; ''
        // is falsy, so we omit the key and keep the projected object clean.
        out.push(
          entry.name ? { name: entry.name, address: entry.address } : { address: entry.address },
        );
      }
    }
  };
  collect(addressparser(bounded), 0);
  return out;
}

/** The first address parsed from a header (e.g. the sender from `From`), or undefined. */
function firstAddress(value?: string): EmailAddress | undefined {
  return addresses(value)[0];
}

function decodeBody(data?: string | null): string {
  return data ? Buffer.from(data, 'base64url').toString('utf8') : '';
}

type Bodies = { plain?: string; html?: string };

/** Whether the part itself carries an `attachment` Content-Disposition. */
function hasAttachmentDisposition(part: gmail_v1.Schema$MessagePart): boolean {
  return /^\s*attachment/i.test(headerMap(part)['content-disposition'] ?? '');
}

/**
 * A MIME part that is a file: one a reader can still reach as an attachment,
 * by its filename, or by its `attachmentId` when it has an `attachment`
 * disposition.
 */
function isFilePart(part: gmail_v1.Schema$MessagePart): boolean {
  return !!part.filename || (!!part.body?.attachmentId && hasAttachmentDisposition(part));
}

/**
 * The text parts that can be a body, in two ranks. `genuine` parts are plain
 * body text, in tree order. `fallback` parts are text that is a file by its
 * disposition alone, or text inside such a part: Gmail leaves a text part
 * with an `attachment` disposition and no filename in place with no
 * `attachmentId` (observed live on 2026-12-19), so nothing lists or downloads
 * it, and it stays readable as the body only when the message has no genuine
 * body of that type. The fallbacks are in tree order too, except inside a
 * part that carries the disposition: there a child with no disposition of its
 * own is that part's own text, and comes ahead of a sibling that has one.
 */
type BodyParts = {
  genuine: gmail_v1.Schema$MessagePart[];
  fallback: gmail_v1.Schema$MessagePart[];
};

/**
 * Collect the body candidates. A file part is never a body, and neither is
 * anything inside one; the same holds for any other part Gmail holds apart
 * from the payload. The body projection and the stored-body read both choose
 * from this one list, in the same order; the stored-body read alone passes
 * over fallback text with its data in place (see `storedBodies`).
 */
function collectBodyParts(
  part: gmail_v1.Schema$MessagePart | undefined,
  found: BodyParts,
  disposed = false,
  depth = 0,
): void {
  if (!part || depth > MAX_DEPTH || isFilePart(part)) {
    return;
  }
  const fallback = disposed || hasAttachmentDisposition(part);
  if (part.mimeType === 'text/plain' || part.mimeType === 'text/html') {
    (fallback ? found.fallback : found.genuine).push(part);
  } else if (part.body?.attachmentId) {
    return;
  }
  // The disposition a child inherits ranks it below a genuine body, never
  // below a sibling that carries one itself.
  const children = part.parts ?? [];
  const ordered = fallback
    ? [
        ...children.filter((child) => !hasAttachmentDisposition(child)),
        ...children.filter(hasAttachmentDisposition),
      ]
    : children;
  for (const child of ordered) {
    collectBodyParts(child, found, fallback, depth + 1);
  }
}

/** The body candidates of a payload, by rank. */
function bodyParts(payload: gmail_v1.Schema$MessagePart | undefined): BodyParts {
  const found: BodyParts = { genuine: [], fallback: [] };
  collectBodyParts(payload, found);
  return found;
}

/** The body candidates in order of precedence: every genuine part, then the fallbacks. */
function bodyCandidates(
  payload: gmail_v1.Schema$MessagePart | undefined,
): gmail_v1.Schema$MessagePart[] {
  const { genuine, fallback } = bodyParts(payload);
  return [...genuine, ...fallback];
}

/** The first text/plain and the first text/html body candidate with data in place. */
function collectBodies(part: gmail_v1.Schema$MessagePart | undefined, acc: Bodies): void {
  for (const { mimeType, body } of bodyCandidates(part)) {
    if (!body?.data) {
      continue;
    }
    if (mimeType === 'text/plain') {
      acc.plain ??= decodeBody(body.data);
    } else {
      acc.html ??= decodeBody(body.data);
    }
  }
}

/**
 * The stored bodies: Gmail holds a large text body (about 1 MB and up,
 * observed live on 2026-12-19) apart from the payload, so its part carries an
 * `attachmentId` and no `data`. Only a part that would be the body counts: the
 * first text/plain and the first text/html body candidate, and only when no
 * genuine candidate ahead of it of that type has its data in place. A genuine
 * stored body is therefore read even when fallback text precedes it in the
 * message. Fallback text with its data in place settles nothing: the tools
 * that read stored bodies strip it by their wider file rule, so a stored body
 * left unread behind it would leave them with no body of that type at all.
 */
function storedBodies(
  payload: gmail_v1.Schema$MessagePart | undefined,
): gmail_v1.Schema$MessagePart[] {
  const { genuine, fallback } = bodyParts(payload);
  const candidates = [...genuine, ...fallback.filter(({ body }) => !body?.data)];
  const settled = new Set<unknown>();
  return candidates.filter(({ mimeType, body }) => {
    if (settled.has(mimeType) || !(body?.data || body?.attachmentId)) {
      return false;
    }
    settled.add(mimeType);
    return !body.data;
  });
}

/** A message with its stored bodies in place, and the parts that hold them. */
type StoredBodiesRead = {
  message: gmail_v1.Schema$Message;
  /** Each part a stored body was read into, and every part around it. */
  holders: ReadonlySet<gmail_v1.Schema$MessagePart>;
};

/**
 * A full-format message with its stored bodies read through
 * `users.messages.attachments.get` and put in place as `body.data`, without
 * the `attachmentId`, so the projections read them as bodies and no longer
 * list them as attachments. At most two reads per message; a message with no
 * stored body is returned as is, with no request. A stored body over the
 * suite's 25 MiB transfer ceiling is refused, never dropped. `holders` names
 * the parts that now hold a read body, for a caller that strips files from
 * the payload by a wider rule than `isFilePart` and must not strip the body.
 * A stored fallback body is read even behind fallback text with its data in
 * place, which only such a caller strips: projected as is, that message still
 * takes the text in place as its body.
 */
export async function readStoredBodies(
  gmail: gmail_v1.Gmail,
  message: gmail_v1.Schema$Message,
): Promise<StoredBodiesRead> {
  const holders = new Set<gmail_v1.Schema$MessagePart>();
  const stored = storedBodies(message.payload);
  if (!message.payload || !stored.length) {
    return { message, holders };
  }
  const cap = { limit: MAX_DOWNLOAD_BYTES, subject: 'Message body', action: 'body reads' };
  const inPlace = new Map<gmail_v1.Schema$MessagePart, gmail_v1.Schema$MessagePart>();
  for (const part of stored) {
    assertWithinCap(part.body?.size, cap);
    const { data } = await gmail.users.messages.attachments.get({
      userId: 'me',
      messageId: message.id ?? '',
      id: part.body?.attachmentId ?? '',
    });
    if (data.data == null) {
      throw new Error('Missing stored message body content.');
    }
    assertWithinCap(Buffer.byteLength(data.data, 'base64url'), cap);
    inPlace.set(part, { ...part, body: { ...part.body, attachmentId: null, data: data.data } });
  }
  const withBodies = (
    part: gmail_v1.Schema$MessagePart,
    depth: number,
  ): gmail_v1.Schema$MessagePart => {
    const body = inPlace.get(part);
    if (body) {
      holders.add(body);
      return body;
    }
    if (!part.parts || depth >= MAX_DEPTH) {
      return part;
    }
    const around = { ...part, parts: part.parts.map((child) => withBodies(child, depth + 1)) };
    if (around.parts.some((child) => holders.has(child))) {
      holders.add(around);
    }
    return around;
  };
  return { message: { ...message, payload: withBodies(message.payload, 0) }, holders };
}

type Attachments = NonNullable<Message['attachments']>;

function collectAttachments(
  part: gmail_v1.Schema$MessagePart | undefined,
  attachments: Attachments,
  depth = 0,
): void {
  if (!part || depth > MAX_DEPTH) {
    return;
  }
  const id = part.body?.attachmentId;
  if (id || part.filename) {
    attachments.push({
      id: id ?? undefined,
      filename: part.filename ?? undefined,
      mimeType: part.mimeType ?? undefined,
      partId: part.partId ?? undefined,
    });
  }
  for (const child of part.parts ?? []) {
    collectAttachments(child, attachments, depth + 1);
  }
}

/** Bound each recipient list across repeated header lines before parsing. */
function recipientList(payload: gmail_v1.Schema$MessagePart | undefined, name: string) {
  let value: string | undefined;
  for (const header of payload?.headers ?? []) {
    if (header.name?.toLowerCase() === name && header.value != null) {
      value = value === undefined ? header.value : `${value}, ${header.value}`;
      if (value.length >= MAX_HEADER_LENGTH) {
        break;
      }
    }
  }
  return value === undefined ? undefined : addresses(value);
}

export function projectMessageMetadata(message: gmail_v1.Schema$Message): Message {
  const headers = headerMap(message.payload);
  const sender = firstAddress(headers['from']);
  const toRecipients = recipientList(message.payload, 'to');
  const ccRecipients = recipientList(message.payload, 'cc');
  const bccRecipients = recipientList(message.payload, 'bcc');
  const participants = [
    sender,
    ...(toRecipients ?? []),
    ...(ccRecipients ?? []),
    ...(bccRecipients ?? []),
  ];
  const names = participants.flatMap((entry) =>
    entry?.name ? [{ emailAddress: entry.address, displayName: entry.name }] : [],
  );
  return {
    id: message.id ?? '',
    threadId: message.threadId ?? undefined,
    historyId: message.historyId ?? undefined,
    labelIds: message.labelIds ?? undefined,
    internalDate: message.internalDate ?? undefined,
    sizeEstimate: message.sizeEstimate ?? undefined,
    viewUrl: message.id
      ? `https://mail.google.com/mail/#all/${encodeURIComponent(message.id)}`
      : undefined,
    snippet: message.snippet ?? undefined,
    subject: headers['subject'],
    sender,
    toRecipients,
    ccRecipients,
    bccRecipients,
    addressDisplayNames: names.length ? names : undefined,
    date: headers['date'],
  };
}

/** Project a raw Gmail message onto the documented Message shape. */
export function projectMessage(message: gmail_v1.Schema$Message): Message {
  const attachments: Attachments = [];
  collectAttachments(message.payload, attachments);
  const attachmentIds = attachments.flatMap(({ id }) => (id ? [id] : []));
  const bodies: Bodies = {};
  collectBodies(message.payload, bodies);
  return {
    ...projectMessageMetadata(message),
    plaintextBody: bodies.plain || undefined,
    htmlBody: bodies.html || undefined,
    attachments: attachments.length ? attachments : undefined,
    attachmentIds: attachmentIds.length ? attachmentIds : undefined,
  };
}

/** Project a raw Gmail draft onto the documented Draft shape. */
export function projectDraft(
  draft: gmail_v1.Schema$Draft,
  format: 'created' | 'metadata' | 'full' | 'raw' = 'full',
): Draft {
  const message = draft.message;
  const threadId = message?.threadId ?? undefined;
  const identity = { id: draft.id ?? '', threadId };
  const viewUrl = threadId
    ? `https://mail.google.com/mail/#drafts/${encodeURIComponent(threadId)}`
    : undefined;
  if (format === 'created') {
    return { ...identity, viewUrl };
  }
  const headers = headerMap(message?.payload);
  const metadata = {
    ...identity,
    toRecipients: recipientList(message?.payload, 'to'),
    ccRecipients: recipientList(message?.payload, 'cc'),
    bccRecipients: recipientList(message?.payload, 'bcc'),
    date: headers['date'],
  };
  if (format === 'metadata') {
    return metadata;
  }
  const bodies: Bodies = {};
  collectBodies(message?.payload, bodies);
  return {
    ...metadata,
    viewUrl,
    messageId: message?.id ?? undefined,
    sender: firstAddress(headers['from']),
    snippet: message?.snippet ?? undefined,
    labelIds: message?.labelIds ?? undefined,
    ...(format === 'raw' ? { raw: message?.raw ?? undefined } : {}),
    subject: headers['subject'],
    plaintextBody: bodies.plain || undefined,
    htmlBody: bodies.html || undefined,
  };
}

/** A line holding nothing but whitespace. */
const BLANK_LINE = /^\s*$/;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * One run of spaces and tabs, kept visible under HTML's whitespace collapsing.
 * A single space between words stays an ordinary, breakable space. Longer
 * interior runs alternate `&nbsp;` and spaces, so no two collapsible spaces
 * touch and the line can still wrap. Runs at either end of the line, or with
 * a tab in them, use `&nbsp;` throughout, since a collapsible space there
 * would be dropped. Tabs sit in a `white-space:pre` span, which keeps their
 * tab stops.
 */
function whitespaceRunToHtml(run: string, offset: number, line: string): string {
  const interior = offset > 0 && offset + run.length < line.length;
  if (interior && run === ' ') {
    return ' ';
  }
  const alternate = interior && !run.includes('\t');
  return run.replace(/\t+| /g, (match, at: number) => {
    if (match !== ' ') {
      return `<span style="white-space:pre">${match}</span>`;
    }
    return alternate && at % 2 === 1 ? ' ' : '&nbsp;';
  });
}

/**
 * Derive an HTML alternative that renders plain text as written: each line
 * break becomes `<br>`, and indentation, runs of spaces, and tabs stay
 * visible. Only whitespace-only lines before the first line of text and after
 * the last are dropped. The source keeps one line per plain-text line; the
 * transfer encoding, not the markup, bounds the emitted line length.
 */
export function plainTextToHtml(body: string): string {
  const lines = body.split(/\r\n|\r|\n/);
  const hasText = (line: string) => !BLANK_LINE.test(line);
  const first = lines.findIndex(hasText);
  if (first === -1) {
    return '';
  }
  const end = lines.length - [...lines].reverse().findIndex(hasText);
  const html = lines
    .slice(first, end)
    .map((line) => escapeHtml(line).replace(/[\t ]+/g, whitespaceRunToHtml))
    .join('<br>\n');
  return `<div>${html}</div>`;
}

/**
 * Build RFC 822 bytes for Gmail media upload, via
 * mail-mime-builder (RFC 2822/2045/2049 compliant: encoded-word headers,
 * multipart, transfer encoding). Pass undefined for `from` when Gmail must
 * supply the sender for a send-only request.
 */
export function buildMessageBytes(args: {
  from: string | undefined;
  to: string[];
  cc?: Optional<string[]>;
  bcc?: Optional<string[]>;
  subject?: Optional<string>;
  body?: Optional<string>;
  htmlBody?: Optional<string>;
  inReplyTo?: Optional<string>;
  references?: Optional<string>;
  attachments?: Optional<MimeAttachment[]>;
  generateHtml?: boolean;
}): Buffer {
  // Strip CR/LF and control characters from every header-bound field: a line
  // break in an address or subject would otherwise inject a new header (e.g. a
  // silent Bcc). Schemas reject these too; this is the choke-point guarantee.
  const msg = createMimeMessage();
  if (args.from === undefined) {
    // The builder derives Message-ID from From. Leave both headers to Gmail.
    for (const field of msg.headers.fields) {
      if (field.name === 'From' || field.name === 'Message-ID') {
        field.disabled = true;
      }
    }
  } else {
    msg.setSender(stripBreaks(args.from));
  }
  msg.setTo(args.to.map(stripBreaks));
  if (args.cc?.length) {
    msg.setCc(args.cc.map(stripBreaks));
  }
  if (args.bcc?.length) {
    msg.setBcc(args.bcc.map(stripBreaks));
  }
  // Subject is a required header for the builder; default to empty when omitted.
  msg.setSubject(stripBreaks(args.subject ?? ''));
  if (args.inReplyTo) {
    msg.setHeader('In-Reply-To', stripBreaks(args.inReplyTo));
  }
  const references = args.references ?? args.inReplyTo;
  if (references) {
    msg.setHeader('References', stripBreaks(references));
  }
  // The builder emits part data verbatim, so text parts arrive here already
  // quoted-printable: an unencoded body line longer than RFC 5322's 998
  // octets would otherwise go out as is.
  const addText = (contentType: 'text/plain' | 'text/html', text: string) =>
    msg.addMessage({
      contentType,
      encoding: 'quoted-printable',
      data: encodeQuotedPrintable(text),
    });
  if (args.body !== undefined) {
    addText('text/plain', args.body);
  }
  if (args.htmlBody !== undefined) {
    addText('text/html', args.htmlBody);
  } else if (args.body !== undefined && args.generateHtml !== false) {
    addText('text/html', plainTextToHtml(args.body));
  }
  if (args.body === undefined && args.htmlBody === undefined) {
    addText('text/plain', '');
  }
  // Attachments arrive pre-encoded (lib/attachment.ts owns reading, sizing,
  // and folding) and pre-sanitized, but filename and contentType are
  // header-bound, so the choke-point guarantee applies to them too: sanitize
  // here regardless of what the producer did. Their presence switches the
  // builder to a multipart/mixed structure.
  for (const [index, attachment] of (args.attachments ?? []).entries()) {
    const inline = !!attachment.inline;
    const part = msg.addAttachment({
      filename: headerParamSafe(attachment.filename) || 'attachment',
      contentType: headerParamSafe(attachment.contentType) || 'application/octet-stream',
      data: attachment.data,
      ...(inline ? { inline, headers: { 'Content-ID': `att${index}` } } : {}),
    });
    // The builder searches the entire disposition, including the filename,
    // for "attachment" and "inline". Classify each part by its flag alone.
    part.isAttachment = () => !inline;
    part.isInlineAttachment = () => inline;
  }
  // mail-mime-builder drops the plain alternative when inline files are present.
  // Supply the related container's first part on this message only.
  if (msg.hasInlineAttachments()) {
    const plain = msg.getMessageByType('text/plain');
    const html = msg.getMessageByType('text/html');
    if (plain && html) {
      const { related, alt } = msg.boundaries;
      msg.dumpTextContent = () =>
        [
          `--${related}`,
          `Content-Type: multipart/alternative; boundary=${alt}`,
          '',
          `--${alt}`,
          plain.dump(),
          `--${alt}`,
          html.dump(),
          `--${alt}--`,
        ].join('\r\n');
    }
  }
  const bytes = Buffer.from(msg.asRaw());
  assertWithinCap(bytes.byteLength, {
    limit: MAX_MESSAGE_BYTES,
    subject: 'The encoded message',
    action: 'compose uploads',
  });
  return bytes;
}

/**
 * Resolve a reply's threading context: fetch the original message for its thread
 * id and `Message-ID` so the new draft/message lands in the same thread with a
 * correct `In-Reply-To`. Returns empty fields when not replying. Shared by the
 * compose handlers (create_draft, send_message) so the threading fetch lives once.
 */
export async function resolveReplyContext(
  gmail: gmail_v1.Gmail,
  replyToMessageId: string | undefined,
): Promise<{ threadId: string | undefined; inReplyTo: string | undefined }> {
  if (!replyToMessageId) {
    return { threadId: undefined, inReplyTo: undefined };
  }
  const { data } = await gmail.users.messages.get({
    userId: 'me',
    id: replyToMessageId,
    format: 'metadata',
    metadataHeaders: ['Message-ID'],
  });
  return {
    threadId: data.threadId ?? undefined,
    inReplyTo:
      data.payload?.headers?.find((header) => header.name?.toLowerCase() === 'message-id')?.value ??
      undefined,
  };
}
