import { photosOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const download_media_item = photosOperation({
  description:
    'Download a picked media item: the original photo, an image scaled to width and height, or a video. Returns base64url-encoded bytes inline, or writes them to disk and returns the path when savePath is set.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/photos/picker/guides/media-items',
  schema,
  handler,
});
