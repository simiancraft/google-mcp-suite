import { z } from 'zod';

/**
 * Provides control over page thumbnail creation.
 *
 * The published `MIME_TYPE_UNSPECIFIED` and `THUMBNAIL_SIZE_UNSPECIFIED`
 * values are not exposed (EXTENDING.md, "Enum policy"); omitting a field asks
 * for the same server default.
 *
 * @see https://developers.google.com/workspace/slides/api/reference/rest/v1/presentations.pages/getThumbnail#ThumbnailProperties
 */
export const ThumbnailProperties = z.strictObject({
  mimeType: z
    .enum(['PNG'])
    .optional()
    .describe(
      'The optional mime type of the thumbnail image. If a mime type is not specified, the default mime type is PNG.',
    ),
  thumbnailSize: z
    .enum(['LARGE', 'MEDIUM', 'SMALL', 'WIDTH2000_PX'])
    .optional()
    .describe(
      'The optional thumbnail image size, by image width: LARGE is 1600px, MEDIUM is 800px, SMALL is 200px, and WIDTH2000_PX is 2000px. When the page height is greater than the width, the width may be less than the specified size. If a thumbnail size is not specified, the server chooses a default size of the image.',
    ),
});
