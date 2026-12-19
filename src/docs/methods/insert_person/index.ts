import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/** One InsertPersonRequest applied via `documents.batchUpdate` (the curated subset; issue #35). */
export const insert_person = docsOperation({
  description:
    'Insert a person smart chip by email address at a UTF-16 index or at the end of a segment.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#InsertPersonRequest',
  schema,
  handler,
});
