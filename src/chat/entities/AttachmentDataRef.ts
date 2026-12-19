import { z } from 'zod';

/**
 * A reference to the attachment data.
 * @see https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.messages.attachments#AttachmentDataRef
 */
export const AttachmentDataRef = z.strictObject({
  resourceName: z
    .string()
    .optional()
    .describe(
      'The resource name of the attachment data. Used with the media API to download the attachment data.',
    ),
  attachmentUploadToken: z
    .string()
    .optional()
    .describe(
      'Opaque token containing a reference to an uploaded attachment. Used to create or update Chat messages with attachments.',
    ),
});
