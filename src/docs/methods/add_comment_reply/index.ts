import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const add_comment_reply = docsOperation({
  description:
    'Reply to a comment or suggestion with post.content, or resolve or reopen a comment.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#AddCommentReplyRequest',
  schema,
  handler,
});
