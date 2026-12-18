import { z } from 'zod';
import { Message } from '../../entities/Message.js';

export const schema = {
  input: z.strictObject({
    messageId: z.string().describe('The unique identifier of the message to fetch.'),
    messageFormat: z
      .enum([
        'MESSAGE_FORMAT_UNSPECIFIED',
        'MINIMAL',
        'FULL_CONTENT',
        'METADATA_ONLY',
        'PLAIN_TEXT',
        'RAW',
      ])
      .default('PLAIN_TEXT')
      .describe(
        'METADATA_ONLY omits subject and snippet. MINIMAL includes them. PLAIN_TEXT adds text and attachments. FULL_CONTENT includes HTML. RAW requires a body-only message.',
      ),
  }),
  output: Message.extend({
    sender: z.string().optional().describe('Sender email address.'),
    toRecipients: z.array(z.string()).optional().describe('Primary recipient addresses.'),
    ccRecipients: z.array(z.string()).optional().describe('Cc recipient addresses.'),
    bccRecipients: z.array(z.string()).optional().describe('Bcc recipient addresses.'),
    date: z.string().optional().describe('Message date in RFC 3339 UTC.'),
    plaintextBody: Message.shape.plaintextBody.describe(
      'Plain text for PLAIN_TEXT or FULL_CONTENT.',
    ),
    attachmentIds: Message.shape.attachmentIds.describe(
      'Attachment IDs for PLAIN_TEXT or FULL_CONTENT.',
    ),
    attachments: Message.shape.attachments.describe(
      'Attachment metadata for PLAIN_TEXT or FULL_CONTENT.',
    ),
  }),
};
