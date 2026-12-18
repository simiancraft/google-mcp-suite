import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const update_named_style = docsOperation({
  description:
    'Update a named style definition in a document tab. Supply text style fields, paragraph style fields, or both. Only the supplied fields change.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#UpdateNamedStyleRequest',
  schema,
  handler,
});
