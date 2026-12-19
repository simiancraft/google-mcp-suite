import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const get_document_suggestions = docsOperation({
  description:
    'Get suggestion threads by document ID, including suggestion IDs, statuses, summaries, head posts, and replies in Docs order.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/get',
  schema,
  handler,
});
