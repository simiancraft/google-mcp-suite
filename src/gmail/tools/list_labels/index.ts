import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * The REST `users.labels.list` returns every label in one call (no paging) with
 * basic fields; color, visibility, and counts are populated only when present.
 * The projection renames `id` -> `labelId` to match the documented shape.
 */
export const list_labels = gmailOperation({
  description: 'List all mailbox labels in one call. Use get_label for missing details.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/list_labels',
  schema,
  handler,
});
