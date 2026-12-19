import { capLabel } from '../../../lib/limits.js';
import { MAX_MESSAGE_BYTES } from '../../lib/limits.js';
import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * Assembles an RFC 822 message and creates a draft. When `replyToMessageId` is
 * given, the original is fetched for its thread and Message-ID so the draft
 * threads correctly. Local files and base64 attachments share one ordered
 * list so inline image references keep their original indices.
 */
export const create_draft = gmailOperation({
  description:
    'Create a draft email, optionally mixing local files and base64 attachments (including inline images). ' +
    'Set includeSignature to append the Gmail web signature. ' +
    'Returns the draft ID and, when available, the thread ID and Gmail link. ' +
    `The complete MIME-encoded message is capped at ${capLabel(MAX_MESSAGE_BYTES)}.`,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/create_draft',
  schema,
  handler,
});
