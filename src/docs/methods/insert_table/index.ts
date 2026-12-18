import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * One InsertTableRequest applied via `documents.batchUpdate` (the curated
 * subset; issue #35). Additive but not idempotent: repeating the insert adds
 * another table (and its preceding newline) each time.
 */
export const insert_table = docsOperation({
  description:
    'Insert an empty table in the body, a header, or a footer. A leading newline puts the table one index past the insertion point. Re-read the document afterwards to target the new cells. Use tabId to target a tab. The default is the first tab.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#InsertTableRequest',
  schema,
  handler,
});
