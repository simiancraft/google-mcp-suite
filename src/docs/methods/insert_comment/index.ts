import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const insert_comment = docsOperation({
  description:
    'Anchor a comment to a document range, optionally assign it, and return the thread and comment update state when available.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#InsertCommentRequest',
  schema,
  handler,
});
