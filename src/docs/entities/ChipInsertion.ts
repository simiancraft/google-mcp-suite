import { z } from 'zod';
import { BatchUpdateInput } from './BatchUpdateInput.js';
import { Location } from './Location.js';

/** A smart chip goes inside a paragraph or at the end of a segment. */
export const ChipInsertion = z
  .strictObject({
    documentId: z.string().min(1).describe('The ID of the document to update.'),
    writeControl: BatchUpdateInput.shape.writeControl,
    location: Location.optional().describe(
      'Insert inside an existing paragraph, outside equations. Omit to append.',
    ),
    endOfSegmentLocation: z
      .strictObject({ segmentId: Location.shape.segmentId, tabId: Location.shape.tabId })
      .optional()
      .describe('Append to a header, footer, footnote, or the body (default). Omit with location.'),
  })
  .refine((args) => args.location === undefined || args.endOfSegmentLocation === undefined, {
    message: 'Specify at most one of location and endOfSegmentLocation.',
  });
