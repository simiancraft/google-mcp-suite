import { photosOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const get_session = photosOperation({
  description: 'Read one Picker session. Only mediaItemsSet true means the selection is ready.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/photos/picker/reference/rest/v1/sessions/get',
  schema,
  handler,
});
