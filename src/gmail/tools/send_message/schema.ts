import { z } from 'zod';
import { Message } from '../../entities/Message.js';
import { headerSafe } from '../../lib/headers.js';

const Attachment = z.strictObject({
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

const recipients = z.array(z.email()).optional();
const identifier = headerSafe.trim().min(1);

export const schema = {
  input: z
    .strictObject({
      to: recipients.describe(
        'Plain email addresses of primary recipients, required unless sending a draft.',
      ),
      cc: recipients.describe('Plain email addresses for carbon copies.'),
      bcc: recipients.describe('Plain email addresses for blind carbon copies.'),
      subject: headerSafe.optional().describe('Subject line.'),
      body: z
        .string()
        .optional()
        .describe('Plain text without Markdown, used as the alternative when htmlBody is present.'),
      htmlBody: z
        .string()
        .optional()
        .describe('Rich HTML content. Only images referencing inline attachments are retained.'),
      attachments: z
        .array(Attachment)
        .optional()
        .describe('Files for a new message, up to 25 MiB combined.'),
      includeSignature: z
        .boolean()
        .default(false)
        .describe('Append the Gmail web signature to a new message. Ignored for drafts.'),
      draftId: identifier
        .optional()
        .describe('Send this draft unchanged, ignoring recipients, subject, and bodies.'),
      replyToMessageId: identifier
        .optional()
        .describe('Reply to this message. Requires message read access.'),
      replyThreadId: identifier
        .optional()
        .describe('Send in this thread without reading the original message.'),
    })
    .refine(
      (a) => !!a.draftId || !!a.to?.length,
      'A new message requires at least one to recipient.',
    )
    .refine((a) => !a.replyThreadId || !a.replyToMessageId, 'Specify only one reply target.')
    .refine(
      (a) => !a.draftId || !(a.attachments?.length || a.replyThreadId || a.replyToMessageId),
      'A draft cannot take attachments or a new reply target.',
    ),
  // The GA Message uses address strings and separate display names.
  output: Message.extend({
    sender: z.string().optional().describe('Sender email address.'),
    toRecipients: z.array(z.string()).optional().describe('Primary email addresses.'),
    ccRecipients: z.array(z.string()).optional().describe('Cc email addresses.'),
    bccRecipients: z.array(z.string()).optional().describe('Bcc email addresses.'),
    date: z.string().optional().describe('Message date in RFC 3339 UTC.'),
    attachments: z
      .array(
        z.object({
          id: z.string().optional().describe('Attachment ID.'),
          mimeType: z.string().optional().describe('Attachment media type.'),
          filename: z.string().optional().describe('Attachment filename.'),
          partId: z.string().optional().describe('MIME part ID.'),
        }),
      )
      .optional()
      .describe('Attachment metadata.'),
    labelIds: z.array(z.string()).optional().describe('Labels on the sent draft.'),
    raw: z.string().optional().describe('Raw MIME content.'),
    threadId: z.string().optional().describe('Containing thread ID.'),
    internalDate: z.string().optional().describe('Creation time in epoch milliseconds.'),
    sizeEstimate: z.int().optional().describe('Estimated size in bytes.'),
    viewUrl: z.string().optional().describe('Message URL in Gmail.'),
    addressDisplayNames: z
      .array(
        z.object({
          emailAddress: z.string().describe('Email address.'),
          displayName: z.string().describe('Display name from the header.'),
        }),
      )
      .optional()
      .describe('Names supplied in address headers.'),
    originalMessageId: z.string().optional().describe('Original forwarded message ID.'),
  }),
};
