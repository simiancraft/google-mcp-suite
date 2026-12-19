import { slidesOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const read_slide_page_thumbnail = slidesOperation({
  description:
    'Read a thumbnail representation of a single slide page in a Google Slides presentation, returning the thumbnail image URL along with its width and height dimensions.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/slides/api/reference/mcp/tools_list/read_slide_page_thumbnail',
  schema,
  handler,
});
