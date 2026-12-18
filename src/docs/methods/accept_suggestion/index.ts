import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const accept_suggestion = docsOperation({
  description: 'Accept a suggestion by ID. Requires edit access to the document.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#AcceptSuggestionRequest',
  schema,
  handler,
});
