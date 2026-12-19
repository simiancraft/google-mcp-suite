import { capLabel, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { MAX_STORED_MESSAGE_BYTES } from '../../lib/limits.js';
import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const import_message = gmailOperation({
  description: `Import an RFC 822 message like receipt over SMTP, with normal scanning and classification but no SPF check; processForCalendar can add calendar invitations. Writes mail into the mailbox without anyone sending it; repeating creates duplicates. Supply either raw up to ${capLabel(MAX_DOWNLOAD_BYTES)} decoded or a local file path up to ${capLabel(MAX_STORED_MESSAGE_BYTES)}. Gmail may reject smaller payloads.`,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/import',
  schema,
  handler,
});
