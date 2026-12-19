import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const insert_dropdown = docsOperation({
  description:
    'Insert a dropdown chip using a dropdownDefinitionId from create_dropdown_definition. Omit index to append. Returns the inserted dropdown when supplied by Docs.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#InsertDropdownRequest',
  schema,
  handler,
});
