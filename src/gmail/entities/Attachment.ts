import { z } from 'zod';
import { headerSafe } from '../lib/headers.js';

/** File supplied with a Gmail message or draft, optionally displayed inline. */
export const Attachment = z.strictObject({
  filename: headerSafe.optional().describe('Filename shown to recipients.'),
  mimeType: headerSafe
    .regex(/^[\w.+-]+\/[\w.+-]+$/)
    .default('application/octet-stream')
    .describe('IANA media type.'),
  content: z.base64().describe('Base64-encoded file bytes.'),
  inline: z
    .boolean()
    .default(false)
    .describe(
      'Display inline using cid:attN in htmlBody, where N indexes all attachments from zero.',
    ),
});

export type Attachment = z.infer<typeof Attachment>;
