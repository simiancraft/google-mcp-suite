import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const get_shared_drive_metadata = driveOperation({
  description: 'Get shared drive metadata by ID. Use list_shared_drives to locate a missing drive.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/get_shared_drive_metadata',
  schema,
  handler,
});
