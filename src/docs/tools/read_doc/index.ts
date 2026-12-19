import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const read_doc = docsOperation({
  description: 'Read a Google Doc as JSON with text, document structure, and optional comments.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
  source: 'https://developers.google.com/workspace/docs/api/reference/mcp/tools_list/read_doc',
  schema,
  handler,
});
