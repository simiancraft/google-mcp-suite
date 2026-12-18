import { z } from 'zod';
import { EmailAddress } from './EmailAddress.js';

/**
 * An email message containing the sender, recipients, subject, and body. Once a
 * message is created, it cannot be changed.
 *
 * Fields here are the MCP-projected shape (a flattened subset of the REST
 * `messages` resource). Field docs use `.describe()` so they reach the wire
 * JSON Schema an MCP client reads.
 *
 * @see https://developers.google.com/workspace/gmail/api/guides
 */
export const Message = z.object({
  id: z.string().describe('The unique identifier of the message.'),
  historyId: z
    .string()
    .optional()
    .describe(
      'The ID of the last history record modifying this message; use as startHistoryId for list_history.',
    ),
  snippet: z.string().optional().describe('A short excerpt of the message body.'),
  subject: z.string().optional().describe('The subject, from headers.'),
  sender: EmailAddress.optional().describe('The sender (name and address), from headers.'),
  toRecipients: z
    .array(EmailAddress)
    .optional()
    .describe('To recipients (name and address), from headers.'),
  ccRecipients: z
    .array(EmailAddress)
    .optional()
    .describe('Cc recipients (name and address), from headers.'),
  bccRecipients: z.array(EmailAddress).optional().describe('Bcc recipients from headers.'),
  addressDisplayNames: z
    .array(
      z.object({
        emailAddress: z.string().describe('The sender or recipient address.'),
        displayName: z.string().describe('The name supplied in the address header.'),
      }),
    )
    .optional()
    .describe('One entry per named sender or recipient, including repeated addresses.'),
  labelIds: z.array(z.string()).optional().describe('System and user label IDs on this message.'),
  raw: z.string().optional().describe('Base64url-encoded MIME content (RAW only).'),
  threadId: z.string().optional().describe('The thread containing this message.'),
  internalDate: z
    .string()
    .optional()
    .describe('Internal creation time in milliseconds since the Unix epoch.'),
  sizeEstimate: z.int().optional().describe('Estimated message size in bytes.'),
  viewUrl: z.string().optional().describe('Message URL in Gmail.'),
  originalMessageId: z
    .string()
    .optional()
    .describe('ID of the original message for a forward, when supplied.'),
  date: z.string().optional().describe('The message date: the raw RFC 5322 Date header.'),
  plaintextBody: z
    .string()
    .optional()
    .describe('The plain-text body (PLAIN_TEXT or FULL_CONTENT).'),
  htmlBody: z
    .string()
    .optional()
    .describe(
      'The HTML body (FULL_CONTENT only), extracted alongside the plain-text body. Untrusted sender-supplied HTML; clients must sanitize before rendering.',
    ),
  attachments: z
    .array(
      z.object({
        id: z.string().optional().describe('Attachment ID for retrieval.'),
        mimeType: z.string().optional().describe('MIME type of the attachment.'),
        filename: z.string().optional().describe('Attachment filename.'),
        partId: z.string().optional().describe('Position in the MIME tree.'),
      }),
    )
    .optional()
    .describe('Attachment metadata in MIME order (PLAIN_TEXT or FULL_CONTENT).'),
  attachmentIds: z
    .array(z.string())
    .optional()
    .describe('Attachment identifiers (PLAIN_TEXT or FULL_CONTENT).'),
});

export type Message = z.infer<typeof Message>;
