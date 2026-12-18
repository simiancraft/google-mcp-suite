import { capLabel, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { MAX_STORED_MESSAGE_BYTES } from '../../lib/limits.js';
import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * Keeps REST's `insert` verb, the exception EXTENDING.md's REST `insert` rule
 * allows: Google defines `messages.insert` as a direct insert similar to IMAP
 * APPEND, storing a message without sending it, and `create_message` would
 * read as compose beside `create_draft` and `send_message`.
 */
export const insert_message = gmailOperation({
  description: `Insert an RFC 822 message like IMAP APPEND, bypassing most scanning and classification. Writes mail into the mailbox without anyone sending it; repeating creates duplicates. Supply either raw up to ${capLabel(MAX_DOWNLOAD_BYTES)} decoded or a local file path up to ${capLabel(MAX_STORED_MESSAGE_BYTES)}. Gmail may reject smaller payloads.`,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/insert',
  schema,
  handler,
});
