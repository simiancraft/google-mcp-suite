import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * Destructive despite the rubric's update default, on EXTENDING.md's
 * standing-side-effect line and the `create_filter` precedent: `autoExpunge`
 * with `expungeBehavior: 'deleteForever'` installs a rule that keeps
 * deleting mail permanently, bypassing the trash, whenever an IMAP client
 * marks a message deleted, long after the call returns.
 *
 * Idempotent because repeating the call sets the same configuration, and
 * closed-world because, unlike `update_vacation`, the setting contacts no one.
 */
export const update_imap = gmailOperation({
  description:
    'Replace IMAP settings; read the current settings first and send every field you want to keep.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings/updateImap',
  schema,
  handler,
});
