import { z } from 'zod';
import { EmbeddedObjectPosition } from './EmbeddedObjectPosition.js';

/**
 * A drawing in a sheet.
 *
 * @see https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/sheets#Drawing
 */
export const Drawing = z.object({
  drawingId: z.number().int().min(0).describe('The ID of the drawing.'),
  position: EmbeddedObjectPosition.optional().describe(
    'The drawing must be on an existing sheet. Google may adjust its width and height to keep them within permitted limits.',
  ),
});

export type Drawing = z.infer<typeof Drawing>;
