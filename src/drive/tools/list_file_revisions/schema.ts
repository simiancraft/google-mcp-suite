import { z } from 'zod';
import { Revision } from '../../entities/Revision.js';

const FileRevision = Revision.pick({ id: true, mimeType: true, modifiedTime: true }).extend({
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
    .describe('Opaque file version from the file metadata ETag, when available.'),
  publishMetadata: z
    .object({
      publishedUrl: z.string().optional().describe('Link to the published revision.'),
      autoPublishEnabled: z.boolean().optional().describe('Whether updates publish automatically.'),
      publishedOutsideDomain: z
        .boolean()
        .optional()
        .describe('Whether publication extends outside the domain.'),
      publishedRevisionId: z.string().optional().describe('ID of the published revision.'),
    })
    .optional()
    .describe('Only present for revisions published to the web.'),
});

export const schema = {
  input: z.strictObject({
    fileId: z.string().min(1).describe('ID of the file whose revisions to list.'),
  }),
  output: z.object({
    revisions: z.array(FileRevision).describe('Revisions returned across all Drive pages.'),
  }),
};
