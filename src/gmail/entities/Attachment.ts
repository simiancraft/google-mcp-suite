import { z } from 'zod';
import { AttachmentFile } from './AttachmentFile.js';

/** File content supplied directly to create_draft. The external attachment id is output only. */
export const Attachment = z.strictObject({
  filename: AttachmentFile.shape.filename.describe('Optional filename shown to recipients.'),
  mimeType: AttachmentFile.shape.mimeType.describe(
    'Bare MIME type, default application/octet-stream.',
  ),
  content: z.base64().describe('Base64-encoded file content.'),
  inline: z
    .boolean()
    .optional()
    .describe(
      'Display inline using an img src of cid:attN in htmlBody, where N is the zero-based index across all attachments. Defaults to false.',
    ),
});
export type Attachment = z.infer<typeof Attachment>;
