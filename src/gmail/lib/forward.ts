import type { gmail_v1 } from '@googleapis/gmail';
import type { Optional } from '../../lib/optionality.js';
import type { MimeAttachment } from './attachment.js';
import { buildMessageBytes, headerMap, plainTextToHtml, projectMessage } from './message.js';

/** Compose from a full Gmail message and any attachments prepared by the caller. */
export function buildForwardBytes(args: {
  original: gmail_v1.Schema$Message;
  from: string | undefined;
  to?: Optional<string[]>;
  cc?: Optional<string[]>;
  bcc?: Optional<string[]>;
  forwardText?: Optional<string>;
  htmlBody?: Optional<string>;
  attachments?: Optional<MimeAttachment[]>;
}): Buffer {
  const { subject, plaintextBody, htmlBody } = projectMessage(args.original);
  const headers = headerMap(args.original.payload);
  const lines = ['---------- Forwarded message ---------'];
  for (const name of ['From', 'Date', 'Subject', 'To', 'Cc']) {
    const value = headers[name.toLowerCase()];
    if (value) {
      lines.push(`${name}: ${value}`);
    }
  }
  const heading = lines.join('\n');

  // Only emit a plain alternative when it can carry both the comment and the original.
  const plain =
    (!args.htmlBody || args.forwardText !== undefined) &&
    (!htmlBody || plaintextBody !== undefined);
  const comment = args.htmlBody || plainTextToHtml(args.forwardText ?? '');
  return buildMessageBytes({
    from: args.from,
    to: args.to ?? [],
    cc: args.cc,
    bcc: args.bcc,
    subject: `Fwd: ${subject ?? ''}`,
    body: plain
      ? [args.forwardText, heading, plaintextBody].filter(Boolean).join('\n\n')
      : undefined,
    htmlBody: [comment, plainTextToHtml(heading), htmlBody ?? plainTextToHtml(plaintextBody ?? '')]
      .filter(Boolean)
      .join('<br>'),
    attachments: args.attachments,
  });
}
