import { open } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { permittedFilePath } from '../../auth/files.js';
import { assertWithinCap, capLabel, MAX_DOWNLOAD_BYTES } from '../../lib/limits.js';
import { ownLookup } from '../../lib/utils/lookup.js';
import type { Attachment, MessageAttachment } from '../entities/Attachment.js';
import type { AttachmentFile } from '../entities/AttachmentFile.js';
import { headerParamSafe } from './headers.js';
import { MAX_MESSAGE_BYTES } from './limits.js';

/**
 * Extension -> MIME type for the attachment types agents actually send.
 * Deliberately small: an unlisted extension degrades to
 * application/octet-stream, which every mail client treats as "download me",
 * never a wrong rendering. Keyed lowercase, without the dot.
 */
const MIME_TYPES: Record<string, string> = {
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  gif: 'image/gif',
  html: 'text/html',
  ics: 'text/calendar',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  json: 'application/json',
  md: 'text/markdown',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  pdf: 'application/pdf',
  png: 'image/png',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  svg: 'image/svg+xml',
  txt: 'text/plain',
  wav: 'audio/wav',
  webp: 'image/webp',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xml: 'application/xml',
  zip: 'application/zip',
};

const FALLBACK_MIME_TYPE = 'application/octet-stream';

/**
 * The `attachments` parameter description, shared by the path-only compose
 * schemas (update_draft, send_message) so the wording and the
 * interpolated cap cannot drift between them or from the constant.
 */
export const ATTACHMENTS_PARAM_DESCRIPTION =
  'Local files to attach; the server reads each path and assembles the MIME message. ' +
  "Paths inside the suite's config directory are refused, and with GOOGLE_MCP_FILES_DIR set, " +
  'paths must be inside that directory. ' +
  'Attachments are delivered as downloads, not inline images (no cid: references). ' +
  `The complete MIME-encoded message, including headers, bodies, and attachments, is capped at ${capLabel(MAX_MESSAGE_BYTES)}; ` +
  'base64 inflates attachments by about 37%, so roughly 25 MiB of files fit.';

/** MIME type for a filename, by extension; octet-stream when unrecognized. */
export function mimeTypeForExtension(filename: string): string {
  const extension = extname(filename).slice(1).toLowerCase();
  return ownLookup(MIME_TYPES, extension) ?? FALLBACK_MIME_TYPE;
}

/**
 * An attachment loaded and encoded for MIME assembly: `data` is standard
 * base64 (the RFC 2045 content-transfer-encoding), folded to 76-character
 * lines because the builder emits the string verbatim and an unfolded
 * multi-megabyte line breaks the RFC 5322 line-length limit.
 */
export type MimeAttachment = {
  filename: string;
  contentType: string;
  data: string;
  inline?: boolean;
};

/** Fold a base64 string to 76-character CRLF-separated lines (RFC 2045 §6.8). */
export function foldBase64(base64: string): string {
  return base64.match(/.{1,76}/g)?.join('\r\n') ?? '';
}

export function mimeAttachments(files: MessageAttachment[] = []): MimeAttachment[] {
  assertWithinCap(
    files.reduce((sum, file) => sum + Buffer.byteLength(file.content, 'base64'), 0),
    {
      limit: MAX_DOWNLOAD_BYTES,
      subject: 'Combined attachment size',
      action: 'message attachments',
    },
  );

  return files.map((file) => ({
    filename: file.filename ?? '',
    contentType: file.mimeType,
    data: foldBase64(file.content),
    inline: file.inline,
  }));
}

export function inlineImages(htmlBody: string | undefined, attachments?: Attachment[]) {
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

const CAP_OPTIONS = {
  limit: MAX_MESSAGE_BYTES,
  subject: 'The encoded attachment total',
  action: 'compose uploads',
} as const;

/** Encoded attachment bytes, including RFC 2045 line folding. */
function encodedSize(size: number): number {
  const base64 = 4 * Math.ceil(size / 3);
  return base64 + 2 * Math.max(0, Math.ceil(base64 / 76) - 1);
}

/**
 * Load base64 content and regular files into MIME-ready parts. Open files only
 * at the path resolved by `permittedFilePath`. Check the decoded and encoded
 * totals before each read and again after it in case the file grew. The message
 * builder checks the complete MIME bytes, including headers and bodies.
 * Returns undefined when there is nothing to attach.
 */
export async function loadAttachments(
  specs: (AttachmentFile | Attachment)[] | undefined,
  decodedLimit?: number,
): Promise<MimeAttachment[] | undefined> {
  if (!specs?.length) {
    return undefined;
  }
  let total = 0;
  let decoded = 0;
  function checkSize(size: number) {
    if (decodedLimit !== undefined) {
      assertWithinCap(decoded + size, {
        limit: decodedLimit,
        subject: 'The decoded attachment total',
        action: 'draft attachments',
      });
    }
    assertWithinCap(total + encodedSize(size), CAP_OPTIONS);
  }
  const out: MimeAttachment[] = [];
  for (const spec of specs) {
    if ('content' in spec) {
      const size = Buffer.byteLength(spec.content, 'base64');
      checkSize(size);
      decoded += size;
      total += encodedSize(size);
      out.push({
        filename: headerParamSafe(spec.filename ?? '') || 'attachment',
        contentType: spec.mimeType ?? FALLBACK_MIME_TYPE,
        data: foldBase64(spec.content),
        inline: spec.inline ?? false,
      });
      continue;
    }
    const file = await open(await permittedFilePath(spec.path), 'r');
    let bytes: Buffer;
    try {
      const stats = await file.stat();
      if (!stats.isFile()) {
        throw new Error(`Attachment path ${spec.path} is not a regular file.`);
      }
      checkSize(stats.size);
      bytes = await file.readFile();
      // Re-check what actually arrived: a file that grew between stat and
      // read must not slip past the ceiling the stat check enforced.
      checkSize(bytes.byteLength);
      decoded += bytes.byteLength;
      total += encodedSize(bytes.byteLength);
    } finally {
      await file.close();
    }
    // A name that sanitizes to nothing still needs a header value; 'attachment'
    // keeps the part well-formed and the recipient's client offers a download.
    const filename = headerParamSafe(spec.filename ?? basename(spec.path)) || 'attachment';
    out.push({
      filename,
      // The type is inferred from the path's extension (the recipient-facing
      // filename may legitimately carry none), falling back after sanitization
      // so the builder never sees an empty content type.
      contentType:
        headerParamSafe(spec.mimeType ?? mimeTypeForExtension(basename(spec.path))) ||
        FALLBACK_MIME_TYPE,
      data: foldBase64(bytes.toString('base64')),
    });
  }
  return out;
}
