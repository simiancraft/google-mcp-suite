import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const update_document_tab_properties = docsOperation({
  description:
    'Rename, move, or change the icon of a document tab by tabId. Only the supplied properties change.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#UpdateDocumentTabPropertiesRequest',
  schema,
  handler,
});
