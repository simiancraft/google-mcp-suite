import { z } from 'zod';
import { headerSafe } from '../../lib/headers.js';
import { schema as send } from '../send_message/schema.js';

const fields = send.input.shape;

export const schema = {
  input: z
    .strictObject({
      messageId: headerSafe.trim().min(1).describe('Gmail message ID to reply to.'),
      body: fields.body,
      htmlBody: fields.htmlBody,
      replyAll: z.boolean().default(false).describe('Include the other To and Cc recipients.'),
      to: fields.to.describe('Plain email addresses overriding the default reply recipients.'),
      cc: fields.cc.describe('Plain email addresses overriding the default Cc recipients.'),
      bcc: fields.bcc,
      attachments: fields.attachments.describe('Reply attachments, up to 25 MiB combined.'),
      includeSignature: fields.includeSignature.describe('Append the Gmail web signature.'),
    })
    .refine((args) => !!args.body || !!args.htmlBody, 'Provide body or htmlBody.'),
  output: send.output.extend({
    labelIds: z.array(z.string()).optional().describe('Labels on the message.'),
  }),
};
