import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const update_dropdown_definition_properties = docsOperation({
  description:
    'Update the supplied dropdown definition properties. Send the complete options list when changing options and map removed selections to replacement IDs. Omit tabId for the first tab.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#UpdateDropdownDefinitionPropertiesRequest',
  schema,
  handler,
});
