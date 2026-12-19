import { photosOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const list_picked_media_items = photosOperation({
  description:
    'List one page of the media the user picked in a ready Picker session, with metadata. Fails with FAILED_PRECONDITION until the selection is ready.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/photos/picker/reference/rest/v1/mediaItems/list',
  schema,
  handler,
});
