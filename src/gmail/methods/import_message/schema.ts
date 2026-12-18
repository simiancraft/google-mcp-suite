import { z } from 'zod';
import { capLabel, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { InternalDateSource } from '../../entities/InternalDateSource.js';
import { Message } from '../../entities/Message.js';
import { base64url } from '../../lib/base64url.js';

export const schema = {
  input: z.strictObject({
    raw: base64url.describe(
      `Whole RFC 822 message, base64url encoded, sent through the JSON raw field; decoded content is capped at ${capLabel(MAX_DOWNLOAD_BYTES)}.`,
    ),
    labelIds: z
      .array(z.string())
      .optional()
      .describe('Labels to apply to the newly stored message.'),
    internalDateSource: InternalDateSource.optional().describe(
      'Use receipt time or the Date header for mailbox ordering; defaults to dateHeader.',
    ),
    deleted: z
      .boolean()
      .optional()
      .describe(
        'Workspace only: store as permanently deleted, visible only to a Google Vault administrator, not in TRASH.',
      ),
    neverMarkSpam: z
      .boolean()
      .optional()
      .describe('Ignore spam classifier decisions and never mark this message as SPAM.'),
    processForCalendar: z
      .boolean()
      .optional()
      .describe('Extract calendar invitations and add meetings to this user Google Calendar.'),
  }),
  output: Message,
};
