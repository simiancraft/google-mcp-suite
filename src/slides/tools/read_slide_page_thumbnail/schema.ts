import { z } from 'zod';
import { ThumbnailProperties } from '../../entities/ThumbnailProperties.js';

export const schema = {
  input: z.strictObject({
    presentationId: z
      .string()
      .describe('The ID of the presentation containing the page to retrieve a thumbnail for.'),
    pageId: z.string().describe('The ID of the slide page to retrieve a thumbnail for.'),
    thumbnailProperties: ThumbnailProperties.optional().describe(
      'The optional properties of the thumbnail image to be returned.',
    ),
  }),
  output: z.object({
    widthPx: z.int().optional().describe('The width of the thumbnail image in pixels.'),
    heightPx: z.int().optional().describe('The height of the thumbnail image in pixels.'),
    contentUrl: z.string().optional().describe('The content URL of the thumbnail image.'),
  }),
};
