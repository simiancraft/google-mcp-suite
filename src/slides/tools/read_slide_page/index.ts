import { slidesOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const read_slide_page = slidesOperation({
  description:
    'Read a single page from a Google Slides presentation as JSON with selected fields and optional comments.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/slides/api/reference/mcp/tools_list/read_slide_page',
  schema,
  handler,
});
