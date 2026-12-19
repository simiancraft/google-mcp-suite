import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const get_start_page_token = driveOperation({
  description:
    'Get the starting page token for listing future changes to the user or, with driveId, ' +
    'a shared drive. Nothing is stored: the caller keeps the token and passes it to ' +
    'list_changes to read what changed after this point.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/drive/api/reference/rest/v3/changes/getStartPageToken',
  schema,
  handler,
});
