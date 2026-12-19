import { z } from 'zod';
import { MessageAttachment } from '../../entities/Attachment.js';
import { headerSafe } from '../../lib/headers.js';
import { schema as getDraft } from '../get_draft/schema.js';

const recipients = z.array(z.email()).optional();

export const schema = {
  input: z.strictObject({
    draftId: z.string().describe('The unique identifier of the draft to update.'),
    to: recipients.describe('Plain email addresses of primary recipients.'),
    cc: recipients.describe('Plain email addresses for carbon copies.'),
    bcc: recipients.describe('Plain email addresses for blind carbon copies.'),
    subject: headerSafe.optional().describe('Subject line.'),
    body: z
      .string()
      .optional()
      .describe(
        'Plain text without Markdown. Used as the alternative to htmlBody. Leave both bodies empty to retain existing content.',
      ),
    htmlBody: z
      .string()
      .optional()
      .describe(
        'Rich HTML content. Only images referencing inline attachments are retained. Leave both bodies empty to retain existing content.',
      ),
    attachments: z
      .array(MessageAttachment)
      .optional()
      .describe(
        'Replacement files, up to 25 MiB combined. Omit or pass an empty list to remove existing files without affecting Drive links.',
      ),
  }),
  output: getDraft.output,
};
