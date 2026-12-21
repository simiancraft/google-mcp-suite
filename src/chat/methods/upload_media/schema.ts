import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { capLabel, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { AttachmentDataRef } from '../../entities/AttachmentDataRef.js';
import { MAX_MEDIA_BYTES } from '../../lib/limits.js';

export const schema = {
  input: z
    .strictObject({
      parent: z
        .string()
        .regex(/^spaces\/[^/]+$/, 'must be spaces/{space}')
        .describe(
          'Resource name of the Chat space in which the attachment is uploaded. Format spaces/{space}.',
        ),
      filename: z
        .string()
        .min(1)
        .describe('The filename of the attachment, including the file extension.'),
      mimeType: z
        .string()
        .regex(/^[\w.+-]+\/[\w.+-]+$/, 'must be a type/subtype MIME type, without parameters')
        .optional()
        .describe('MIME type of the media bytes. Defaults to application/octet-stream.'),
      base64Content: z
        .base64()
        .optional()
        .describe(
          `The attachment bytes encoded as base64, up to ${capLabel(MAX_DOWNLOAD_BYTES)} decoded. Omit when using path.`,
        ),
      path: z
        .string()
        .min(1)
        .refine(isAbsolute, 'must be an absolute path')
        .optional()
        .describe(
          `Absolute path on this server to the file to upload, up to ${capLabel(MAX_MEDIA_BYTES)}. Omit when using base64Content. ` +
            "Paths inside the suite's config directory are refused, and with GOOGLE_MCP_FILES_DIR set, " +
            'the path must be inside that directory. It must name a regular file.',
        ),
    })
    .refine(({ base64Content, path }) => (base64Content === undefined) !== (path === undefined), {
      message: 'Supply exactly one of base64Content or path.',
    }),
  output: z.object({
    attachmentDataRef: AttachmentDataRef.optional().describe(
      'Reference to the uploaded attachment.',
    ),
  }),
};
