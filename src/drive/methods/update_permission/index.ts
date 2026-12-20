import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const update_permission = driveOperation({
  description:
    'Patch a permission, including its role or expiration. Transferring ownership demotes the current owner to writer.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  source: 'https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions/update',
  schema,
  handler,
});
