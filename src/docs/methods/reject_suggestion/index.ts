import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const reject_suggestion = docsOperation({
  description: 'Reject a suggestion by ID. Requires edit access or authorship of the suggestion.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#RejectSuggestionRequest',
  schema,
  handler,
});
