import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const share_file = driveOperation({
  description:
    'Share a Drive item with exactly one recipient. New email grants send a notification. anyoneWithLink enables public link access. Existing roles can only increase. Chat spaces are unsupported.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  source: 'https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/share_file',
  schema,
  handler,
});
