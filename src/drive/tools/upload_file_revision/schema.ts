import { z } from 'zod';
import { Revision } from '../../entities/Revision.js';

export const schema = {
  input: z
    .strictObject({
      fileId: z.string().min(1).describe('ID of the existing blob file.'),
      base64Content: z
        .base64()
        .optional()
        .describe('Binary content encoded as base64. Omit when using textContent.'),
      textContent: z.string().optional().describe('UTF-8 text. Omit when using base64Content.'),
      contentMimeType: z.string().min(1).describe('MIME type of the uploaded content.'),
      etag: z
        .string()
        .min(1)
        .optional()
        .describe(
          'Included for GA schema compatibility. Omit this field. The server refuses it because Drive REST v3 ignores If-Match on uploads.',
        ),
    })
    .refine((args) => (args.textContent === undefined) !== (args.base64Content === undefined), {
      message: 'Provide exactly one of textContent and base64Content.',
    }),
  output: Revision.pick({ id: true, mimeType: true, modifiedTime: true }).extend({
    lastModifyingUserName: z
      .string()
      .optional()
      .describe('Display name of the last user to modify this revision.'),
    pinned: z
      .boolean()
      .optional()
      .describe('Whether the revision is protected from automatic purging.'),
    canDownload: z.boolean().optional().describe('Whether the caller can download this revision.'),
    fileEtag: z
      .string()
      .optional()
      .describe('Always absent because Drive REST v3 returns no ETag for uploads.'),
    publishMetadata: z
      .object({
        publishedUrl: z.string().optional().describe('Link to the published revision.'),
        autoPublishEnabled: z
          .boolean()
          .optional()
          .describe('Whether updates publish automatically.'),
        publishedOutsideDomain: z
          .boolean()
          .optional()
          .describe('Whether publication extends outside the domain.'),
        publishedRevisionId: z.string().optional().describe('ID of the published revision.'),
      })
      .optional()
      .describe('Only present for revisions published to the web.'),
  }),
};
