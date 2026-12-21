import { capLabel, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { MAX_MEDIA_BYTES } from '../../lib/limits.js';
import { chatOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * Uploads the bytes only: the attachment reaches a conversation when a
 * message is created with the returned `attachmentDataRef`. Repeating the
 * call uploads again and returns a different reference, so it is not
 * idempotent.
 */
export const upload_media = chatOperation({
  description:
    'Upload an attachment to a Chat space and return its attachmentDataRef, which a message then references. ' +
    `Supply the bytes as base64Content (up to ${capLabel(MAX_DOWNLOAD_BYTES)} decoded) or as a file path on this server (up to ${capLabel(MAX_MEDIA_BYTES)}). ` +
    'Chat blocks certain file types.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/chat/api/reference/rest/v1/media/upload',
  schema,
  handler,
});
