import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * Destructive on the standing-side-effect precedent of `create_filter`: an
 * enabled responder keeps acting on incoming mail after the call returns.
 * Open-world on the precedent of the sends (`send_message`, `send_draft`),
 * because the responder emails incoming senders. Idempotent because repeating
 * the call sets the same configuration.
 */
export const update_vacation = gmailOperation({
  description:
    'Replace vacation responder settings; read the current settings first and send every field you want to keep.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: true,
  },
  source:
    'https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings/updateVacation',
  schema,
  handler,
});
