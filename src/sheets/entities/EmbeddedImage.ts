import { z } from 'zod';
import { EmbeddedObjectPosition } from './EmbeddedObjectPosition.js';

/**
 * An image embedded in a sheet, floating over the grid.
 *
 * @see https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/sheets#EmbeddedImage
 */
export const EmbeddedImage = z.object({
  embeddedImageId: z.number().int().min(0).describe('The ID of the embedded image.'),
  position: EmbeddedObjectPosition.optional().describe('The position of the embedded image.'),
});

export type EmbeddedImage = z.infer<typeof EmbeddedImage>;
