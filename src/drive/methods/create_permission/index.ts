import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const create_permission = driveOperation({
  description:
    'Grant access to a user, group, domain, or anyone. Users and groups are emailed by default. Ownership transfer demotes the current owner to writer.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  source: 'https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions/create',
  schema,
  handler,
});
