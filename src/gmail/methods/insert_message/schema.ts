import { z } from 'zod';
import { InternalDateSource } from '../../entities/InternalDateSource.js';
import { Message } from '../../entities/Message.js';
import { messageSource } from '../../lib/messageSource.js';

export const schema = {
  input: messageSource.safeExtend({
    labelIds: z
      .array(z.string())
      .optional()
      .describe('Labels to apply to the newly stored message.'),
    internalDateSource: InternalDateSource.optional().describe(
      'Use receipt time or the Date header for mailbox ordering; defaults to receivedTime.',
    ),
    deleted: z
      .boolean()
      .optional()
      .describe(
        'Workspace only: store as permanently deleted, visible only to a Google Vault administrator, not in TRASH.',
      ),
  }),
  output: Message,
};
