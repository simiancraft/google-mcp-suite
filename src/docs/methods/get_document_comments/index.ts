import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const get_document_comments = docsOperation({
  description:
    'Get comment threads and anchor ranges across all tabs. Set commentsViewMode to COMMENTS_VIEW_MODE_INCLUDED to request comments. The default omits comments.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/get',
  schema,
  handler,
});
