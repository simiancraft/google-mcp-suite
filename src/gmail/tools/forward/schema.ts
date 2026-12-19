import { z } from 'zod';
import { headerSafe } from '../../lib/headers.js';
import { schema as send } from '../send_message/schema.js';

const fields = send.input.shape;

export const schema = {
  input: z.strictObject({
    messageId: headerSafe.trim().min(1).describe('Gmail message ID to forward.'),
    to: fields.to.describe('Plain email addresses of primary recipients.'),
    cc: fields.cc,
    bcc: fields.bcc,
    attachments: fields.attachments.describe(
      'New files, up to 25 MiB including original attachments.',
    ),
    includeSignature: fields.includeSignature.describe('Append the Gmail web signature.'),
    forwardText: z
      .string()
      .optional()
      .describe('Plain comment without Markdown, also used as the alternative to htmlBody.'),
    htmlBody: fields.htmlBody.describe(
      'HTML comment before the original. Only images referencing inline attachments are retained.',
    ),
  }),
  output: send.output.extend({
    labelIds: z.array(z.string()).optional().describe('Labels on the message.'),
  }),
};
