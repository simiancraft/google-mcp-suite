import { z } from 'zod';
import { SectionColumnProperties } from './SectionColumnProperties.js';

/**
 * Writable section styles. Header and footer IDs are read-only, and
 * insert_section_break sets sectionType. Dimensions are supplied in points
 * and converted to PT at the request boundary.
 * The mask uses every supplied key, so the three page settings require
 * concrete values whenever present.
 *
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents#SectionStyle
 */
export const SectionStyle = z.strictObject({
  columnProperties: z
    .array(SectionColumnProperties)
    .max(3)
    .optional()
    .describe(
      'The columns the section contains, one entry per column (an empty object per column lets Docs compute equal widths). Sections can have at most three columns; when updating, providing an empty list restores the single-column layout, and omitting the field leaves the columns unchanged (the update mask is derived from the provided keys).',
    ),
  columnSeparatorStyle: z
    .enum(['NONE', 'BETWEEN_EACH_COLUMN'])
    .optional()
    .describe(
      'The style of column separators: NONE renders no separator lines, BETWEEN_EACH_COLUMN renders one between each column.',
    ),
  contentDirection: z
    .enum(['LEFT_TO_RIGHT', 'RIGHT_TO_LEFT'])
    .optional()
    .describe(
      'The content direction of the section. Updating it also flips the start and end margins.',
    ),
  pageNumberStart: z
    .int32()
    .exactOptional()
    .describe('The page number to start this section with. No visible effect in pageless mode.'),
  flipPageOrientation: z
    .boolean()
    .exactOptional()
    .describe(
      'Whether to swap the document page width and height for this section. No visible effect in pageless mode.',
    ),
  useFirstPageHeaderFooter: z
    .boolean()
    .exactOptional()
    .describe(
      'Whether to use a distinct header and footer on the first page of this section. No visible effect in pageless mode.',
    ),
  marginTop: z
    .number()
    .min(0)
    .optional()
    .describe('The top page margin of the section, in points.'),
  marginBottom: z
    .number()
    .min(0)
    .optional()
    .describe('The bottom page margin of the section, in points.'),
  marginLeft: z
    .number()
    .min(0)
    .optional()
    .describe(
      'The left page margin of the section, in points. Updating it adjusts column style in the section.',
    ),
  marginRight: z
    .number()
    .min(0)
    .optional()
    .describe(
      'The right page margin of the section, in points. Updating it adjusts column style in the section.',
    ),
  marginHeader: z
    .number()
    .min(0)
    .optional()
    .describe('The header margin of the section, in points.'),
  marginFooter: z
    .number()
    .min(0)
    .optional()
    .describe('The footer margin of the section, in points.'),
});

export type SectionStyle = z.infer<typeof SectionStyle>;
