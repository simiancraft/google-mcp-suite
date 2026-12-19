import { z } from 'zod';
import { headerSafe } from '../lib/headers.js';
import { AttachmentFile } from './AttachmentFile.js';

const inlineDescription =
  'Display inline using cid:attN in htmlBody, where N indexes all attachments from zero. Defaults to false.';

/** Base64 file supplied alongside local files in create_draft. */
export const Attachment = z.strictObject({
  filename: AttachmentFile.shape.filename.describe('Filename shown to recipients.'),
  mimeType: AttachmentFile.shape.mimeType.describe(
    'Bare MIME type, default application/octet-stream.',
  ),
  content: z.base64().describe('Base64-encoded file content.'),
  inline: z.boolean().optional().describe(inlineDescription),
});
export type Attachment = z.infer<typeof Attachment>;

/** Message tools accept an empty filename and apply defaults when parsing the input. */
export const MessageAttachment = Attachment.extend({
  filename: headerSafe.optional().describe('Filename shown to recipients.'),
  mimeType: Attachment.shape.mimeType
    .unwrap()
    .default('application/octet-stream')
    .describe('IANA media type.'),
  inline: z.boolean().default(false).describe(inlineDescription),
});
export type MessageAttachment = z.infer<typeof MessageAttachment>;
