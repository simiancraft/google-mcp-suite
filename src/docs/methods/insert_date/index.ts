import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/** One InsertDateRequest applied via `documents.batchUpdate` (the curated subset; issue #35). */
export const insert_date = docsOperation({
  description:
    'Insert a date element at a UTF-16 index or append it to the body, header, or footer. Use tabId to target a tab. The default is the first tab.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#InsertDateRequest',
  schema,
  handler,
});
