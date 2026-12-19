import { slidesOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const update_presentation = slidesOperation({
  description:
    'Update a Google Slides presentation with an ordered list of batchUpdate requests. ' +
    'The requests are applied together atomically, and replies come back in request order. ' +
    'A batch can delete content, and repeating it can apply its changes again; after a timeout or server error, read the presentation before resending.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  source:
    'https://developers.google.com/workspace/slides/api/reference/mcp/tools_list/update_presentation',
  schema,
  handler,
});
