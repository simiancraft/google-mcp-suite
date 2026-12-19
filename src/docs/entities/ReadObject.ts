import { z } from 'zod';
import { OptionalColor } from './OptionalColor.js';
import { ParagraphBorder } from './ParagraphBorder.js';

export const InlineObjectElement = z.object({
  inlineObjectId: z.string().describe('Key in the enclosing inlineObjects map, when available.'),
  startIndex: z.number().int().optional().describe('Start of the placeholder in UTF-16 units.'),
  endIndex: z
    .number()
    .int()
    .optional()
    .describe('Exclusive end of the placeholder in UTF-16 units.'),
});

const ImageProperties = z.object({
  contentUri: z.string().optional().describe('Temporary URI for the image content.'),
  sourceUri: z.string().optional().describe('Original image source URI.'),
  angle: z.number().optional().describe('Clockwise rotation in radians.'),
  brightness: z.number().optional().describe('Brightness adjustment.'),
  contrast: z.number().optional().describe('Contrast adjustment.'),
  transparency: z.number().optional().describe('Image transparency.'),
  cropProperties: z
    .object({
      angle: z.number().optional().describe('Crop rotation in radians.'),
      offsetTop: z.number().optional().describe('Top crop as a fraction of image height.'),
      offsetBottom: z.number().optional().describe('Bottom crop as a fraction of image height.'),
      offsetLeft: z.number().optional().describe('Left crop as a fraction of image width.'),
      offsetRight: z.number().optional().describe('Right crop as a fraction of image width.'),
    })
    .optional()
    .describe('Crop offsets and rotation.'),
});

export const BorderState = z.enum(['RENDERED', 'NOT_RENDERED']);
export const ObjectLayout = z.enum([
  'WRAP_TEXT',
  'BREAK_LEFT',
  'BREAK_RIGHT',
  'BREAK_LEFT_RIGHT',
  'IN_FRONT_OF_TEXT',
  'BEHIND_TEXT',
]);

/** Embedded content shared by inline and positioned objects.
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents#EmbeddedObject
 */
const EmbeddedObject = z.object({
  title: z.string().optional().describe('Object title.'),
  description: z.string().optional().describe('Object description.'),
  imageProperties: ImageProperties.optional().describe('Image source and adjustments.'),
  embeddedDrawingProperties: z.object({}).optional().describe('Present for an embedded drawing.'),
  linkedContentReference: z
    .object({
      sheetsChartReference: z
        .object({
          spreadsheetId: z.string().optional().describe('Source spreadsheet ID.'),
          chartId: z.number().int().optional().describe('Chart ID within the spreadsheet.'),
        })
        .optional()
        .describe('Linked Sheets chart.'),
    })
    .optional()
    .describe('Source of linked content.'),
  size: z
    .object({
      width: z.number().optional().describe('Width in points.'),
      height: z.number().optional().describe('Height in points.'),
    })
    .optional()
    .describe('Object dimensions.'),
  marginTop: z.number().optional().describe('Top margin in points.'),
  marginBottom: z.number().optional().describe('Bottom margin in points.'),
  marginLeft: z.number().optional().describe('Left margin in points.'),
  marginRight: z.number().optional().describe('Right margin in points.'),
  embeddedObjectBorder: z
    .object({
      color: OptionalColor.optional().describe('Border color.'),
      width: z.number().optional().describe('Border width in points.'),
      dashStyle: ParagraphBorder.shape.dashStyle,
      propertyState: BorderState.optional().describe('Whether the border renders.'),
    })
    .optional()
    .describe('Border around the object.'),
});

const objectId = z.string().optional().describe('The ID of this object.');
const embeddedObject = EmbeddedObject.optional().describe('Embedded content and dimensions.');

export const InlineObject = z.object({
  objectId,
  inlineObjectProperties: z
    .object({ embeddedObject })
    .optional()
    .describe('Properties of the inline object.'),
});

export const PositionedObject = z.object({
  objectId,
  positionedObjectProperties: z
    .object({
      embeddedObject,
      positioning: z
        .object({
          layout: ObjectLayout.optional().describe('How text flows around the object.'),
          leftOffset: z
            .number()
            .optional()
            .describe('Left edge offset from the paragraph start in points.'),
          topOffset: z
            .number()
            .optional()
            .describe('Top edge offset from the paragraph start in points.'),
        })
        .optional()
        .describe('Placement relative to the paragraph anchor.'),
    })
    .optional()
    .describe('Properties of the positioned object.'),
});
