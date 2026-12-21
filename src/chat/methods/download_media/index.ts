import { capLabel, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { MAX_MEDIA_BYTES } from '../../lib/limits.js';
import { chatOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * Downloads by the media resource name (`attachmentDataRef.resourceName`),
 * which user OAuth can read off a message. The attachment metadata lookup
 * `spaces.messages.attachments.get` is app-only and stays separate.
 */
export const download_media = chatOperation({
  description:
    'Download the bytes of an uploaded Chat attachment by its attachmentDataRef.resourceName. ' +
    `Returns base64-encoded bytes inline (up to ${capLabel(MAX_DOWNLOAD_BYTES)}), or streams them to disk and returns the path when savePath is set (up to ${capLabel(MAX_MEDIA_BYTES)}). ` +
    'Drive file attachments are read through the Drive API by their driveFileId instead.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/chat/api/reference/rest/v1/media/download',
  schema,
  handler,
});
