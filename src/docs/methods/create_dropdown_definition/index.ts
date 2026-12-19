import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const create_dropdown_definition = docsOperation({
  description:
    'Create a dropdown definition with 2 to 50 options and return its dropdownDefinitionId. Omit tabId for the first tab.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#CreateDropdownDefinitionRequest',
  schema,
  handler,
});
