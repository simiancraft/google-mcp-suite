import { z } from 'zod';
import { capLabel, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { Attachment } from '../../entities/Attachment.js';
import { AttachmentFile } from '../../entities/AttachmentFile.js';
import { Draft } from '../../entities/Draft.js';
import { headerSafe } from '../../lib/headers.js';

export const schema = {
  input: z.strictObject({
    to: z.array(headerSafe).min(1).describe('Primary recipients.'),
    cc: z.array(headerSafe).optional().describe('Cc recipients.'),
    bcc: z.array(headerSafe).optional().describe('Bcc recipients.'),
    subject: headerSafe.optional().describe('The subject line.'),
    body: z
      .string()
      .optional()
      .describe(
        'Plain-text content; also derives an HTML alternative unless htmlBody is supplied.',
      ),
    htmlBody: z
      .string()
      .optional()
      .describe('HTML content, used instead of the alternative derived from body.'),
    replyToMessageId: headerSafe.optional().describe('Id of the message being replied to.'),
    attachments: z
      .array(z.union([AttachmentFile, Attachment]))
      .optional()
      .describe(
        `Local files and base64 attachments, up to ${capLabel(MAX_DOWNLOAD_BYTES)} combined before encoding.`,
      ),
    includeSignature: z
      .boolean()
      .optional()
      .describe(
        'Append the sender’s configured Gmail web signature to the HTML body. Defaults to false.',
      ),
  }),
  output: Draft,
};
