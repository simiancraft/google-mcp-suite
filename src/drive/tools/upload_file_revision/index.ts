import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const upload_file_revision = driveOperation({
  description:
    'Replace the content of an existing Drive blob with a new revision (up to 25 MiB decoded). ' +
    'Use textContent for UTF-8 or base64Content for binary data. If the file is missing, try search_files.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  source:
    'https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/upload_file_revision',
  schema,
  handler,
});
