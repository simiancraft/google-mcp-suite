import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const update_comment_post = docsOperation({
  description:
    'Replace the text of your own comment head or reply in a comment or suggestion thread.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#UpdateCommentPostRequest',
  schema,
  handler,
});
