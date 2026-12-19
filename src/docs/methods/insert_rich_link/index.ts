import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/** One InsertRichLinkRequest applied via `documents.batchUpdate` (the curated subset; issue #35). */
export const insert_rich_link = docsOperation({
  description: 'Insert a rich-link smart chip by URI at a UTF-16 index or at the end of a segment.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#InsertRichLinkRequest',
  schema,
  handler,
});
