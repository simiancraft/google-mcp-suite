import { z } from 'zod';
import { ChatAttachmentMetadata } from './ChatAttachmentMetadata.js';
import { User } from './User.js';

const attachments = z
  .array(ChatAttachmentMetadata)
  .optional()
  .describe('Files attached to the message.');
const messageId = z
  .string()
  .optional()
  .describe('Resource name spaces/{space}/messages/{message}.');

const QuotedMessageMetadata = z.object({
  messageId,
  lastUpdateTime: z
    .string()
    .optional()
    .describe('Creation or last edit time of the quoted message.'),
  quoteType: z.enum(['REPLY', 'FORWARD']).optional().describe('How the original was quoted.'),
  plaintextBody: z
    .string()
    .optional()
    .describe('Snapshot in plain text for replies or Markdown for forwards.'),
  sender: z.string().optional().describe('Original author display name.'),
  attachments,
  forwardedMetadata: z
    .object({
      conversationId: z.string().optional().describe('Source conversation resource name.'),
      conversationDisplayName: z.string().optional().describe('Source name when forwarded.'),
    })
    .optional()
    .describe('Source of a forwarded message.'),
});

/** A message sent in a Google Chat conversation. */
export const ChatMessage = z.object({
  messageId,
  threadId: z.string().describe('Thread resource name or empty for unthreaded messages.'),
  plaintextBody: z.string().optional().describe('Message body in Markdown when available.'),
  sender: User.optional().describe('Author of the message.'),
  createTime: z.string().optional().describe('Message creation timestamp.'),
  threadedReply: z.boolean().optional().describe('Whether the message replies within a thread.'),
  attachments,
  reactionSummaries: z
    .array(
      z.object({
        emoji: z.string().optional().describe('Unicode emoji or custom emoji name.'),
        count: z.int().optional().describe('Total reactions with this emoji.'),
      }),
    )
    .optional()
    .describe('Reactions grouped by emoji.'),
  quotedMessageMetadata: QuotedMessageMetadata.optional().describe(
    'Original message quoted or forwarded.',
  ),
});

export const messagePage = z.object({
  messages: z.array(ChatMessage).describe('Matching messages, newest first.'),
  nextPageToken: z
    .string()
    .optional()
    .describe('Pass as pageToken to continue, even after an empty page.'),
});
