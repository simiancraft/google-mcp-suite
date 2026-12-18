import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const copy_file_with_comments = driveOperation({
  description:
    'Copy a file with its open (unresolved) comments. For a copy without comments, use copy_file.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/drive/api/reference/rest/v3/files/copy',
  schema,
  handler,
});
