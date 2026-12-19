import { z } from 'zod';
import { Draft } from '../../entities/Draft.js';

export const schema = {
  input: z.strictObject({
    draftId: z.string().describe('The unique identifier of the draft to fetch.'),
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
        'PLAIN_TEXT (default) includes text without HTML. FULL_CONTENT includes HTML. MINIMAL includes headers and snippet. METADATA_ONLY also omits subject and snippet. RAW returns MIME for simple body-only drafts.',
      ),
  }),
  output: Draft.extend({
    toRecipients: z.array(z.string()).optional().describe('To email addresses.'),
    ccRecipients: z.array(z.string()).optional().describe('Cc email addresses.'),
    bccRecipients: z.array(z.string()).optional().describe('Bcc email addresses.'),
    date: z.string().optional().describe('Draft date as an RFC 3339 UTC timestamp.'),
    messageId: z.string().optional().describe('ID of the message in the draft.'),
    sender: z.string().optional().describe('Sender email address.'),
    snippet: z.string().optional().describe('Snippet of the message body.'),
    labelIds: z.array(z.string()).optional().describe('Labels on the draft message.'),
    raw: z.string().optional().describe('Raw MIME content in RAW format only.'),
    viewUrl: z.string().optional().describe('Draft URL in Gmail.'),
  }),
};
