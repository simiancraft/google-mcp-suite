import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const list_permissions = driveOperation({
  description:
    'List one page of permissions, including IDs, ownership, expiration, and inheritance details.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions/list',
  schema,
  handler,
});
