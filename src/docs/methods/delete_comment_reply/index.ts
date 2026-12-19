import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const delete_comment_reply = docsOperation({
  description:
    'Delete your own reply without an action or assignment from a comment or suggestion thread.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#DeleteCommentReplyRequest',
  schema,
  handler,
});
