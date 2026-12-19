import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const update_dropdown_properties = docsOperation({
  description:
    'Change the selected option of a dropdown chip by dropdownId from get_document or insert_dropdown.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#UpdateDropdownPropertiesRequest',
  schema,
  handler,
});
