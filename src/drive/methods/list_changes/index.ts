import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const list_changes = driveOperation({
  description:
    'Read one page of changes for the user or, with driveId, a shared drive, after a ' +
    'caller-held pageToken from get_start_page_token, the previous page, or a saved ' +
    'newStartPageToken. Removals arrive as entries with removed set. Follow nextPageToken ' +
    'until newStartPageToken appears, and save that checkpoint only after consuming the ' +
    'final page; nothing is stored here.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/drive/api/reference/rest/v3/changes/list',
  schema,
  handler,
});
