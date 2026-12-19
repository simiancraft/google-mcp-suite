import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { narrow } from '../../lib/utils/narrow.js';
import { ChatAttachmentMetadata } from '../entities/ChatAttachmentMetadata.js';
import { ChatMessage } from '../entities/ChatMessage.js';
import { User } from '../entities/User.js';

export function projectUser(user: chat_v1.Schema$User): z.infer<typeof User> {
  return {
    userId: user.name ?? undefined,
    displayName: user.displayName ?? undefined,
    email: user.type === 'HUMAN' ? (user.email ?? undefined) : undefined,
    userType: narrow(user.type === 'BOT' ? 'APP' : user.type, User.shape.userType.unwrap().options),
  };
}

function attachment(file: chat_v1.Schema$Attachment) {
  return {
    attachmentId: file.name ?? undefined,
    filename: file.contentName ?? undefined,
    mimeType: file.contentType ?? undefined,
    source: narrow(file.source, ChatAttachmentMetadata.shape.source.unwrap().options),
    driveFileId:
      file.source === 'DRIVE_FILE' ? (file.driveDataRef?.driveFileId ?? undefined) : undefined,
  };
}

function quote(metadata: chat_v1.Schema$QuotedMessageMetadata) {
  const snapshot = metadata.quotedMessageSnapshot;
  const forward = metadata.quoteType === 'FORWARD';
  const origin = forward && metadata.forwardedMetadata;
  return {
    messageId: metadata.name ?? undefined,
    lastUpdateTime: metadata.lastUpdateTime ?? undefined,
    quoteType: narrow(
      metadata.quoteType,
      ChatMessage.shape.quotedMessageMetadata.unwrap().shape.quoteType.unwrap().options,
    ),
    plaintextBody: (forward ? snapshot?.formattedText : snapshot?.text) ?? undefined,
    sender: snapshot?.sender ?? undefined,
    attachments: forward ? snapshot?.attachments?.map(attachment) : undefined,
    forwardedMetadata: origin
      ? {
          conversationId: origin.space ?? undefined,
          conversationDisplayName: origin.spaceDisplayName ?? undefined,
        }
      : undefined,
  };
}

export function projectMessage(message: chat_v1.Schema$Message): z.infer<typeof ChatMessage> {
  return {
    messageId: message.name ?? undefined,
    threadId: message.thread?.name ?? '',
    plaintextBody: message.formattedText ?? message.text ?? undefined,
    sender: message.sender && projectUser(message.sender),
    createTime: message.createTime ?? undefined,
    threadedReply: message.threadReply ?? undefined,
    attachments: message.attachment?.map(attachment),
    reactionSummaries: message.emojiReactionSummaries?.map(({ emoji, reactionCount }) => ({
      emoji: emoji?.unicode ?? emoji?.customEmoji?.emojiName ?? undefined,
      count: reactionCount ?? undefined,
    })),
    quotedMessageMetadata: message.quotedMessageMetadata && quote(message.quotedMessageMetadata),
  };
}
