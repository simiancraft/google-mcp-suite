import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const delete_dropdown_definition = docsOperation({
  description: 'Delete a dropdown definition by ID. Omit tabId for the first tab.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#DeleteDropdownDefinitionRequest',
  schema,
  handler,
});
