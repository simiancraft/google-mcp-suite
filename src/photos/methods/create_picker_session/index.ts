import { photosOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const create_picker_session = photosOperation({
  description:
    'Start a Google Photos selection. Give the user pickerUri and retain id for polling.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/photos/picker/reference/rest/v1/sessions/create',
  schema,
  handler,
});
