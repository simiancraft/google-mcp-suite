import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const list_shared_drives = driveOperation({
  description:
    'Search shared drives by name using contains, =, or != and single-quoted values. Combine clauses with and, or, not, and parentheses. Use nextPageToken to paginate.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/list_shared_drives',
  schema,
  handler,
});
