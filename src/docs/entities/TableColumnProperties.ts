import { z } from 'zod';

/**
 * The properties an agent can set on table columns: the width type and, for
 * fixed-width columns, the width in points (the fontSize precedent: a plain
 * number here, a PT Dimension on the wire). Docs can clear the stored
 * width when the width type changes.
 *
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents#TableColumnProperties
 */
export const TableColumnProperties = z.strictObject({
  widthType: z
    .enum(['EVENLY_DISTRIBUTED', 'FIXED_WIDTH'])
    .optional()
    .describe(
      'EVENLY_DISTRIBUTED clears the stored width and shares the usable width equally among such columns. FIXED_WIDTH requires width.',
    ),
  width: z
    .number()
    .min(5)
    .optional()
    .describe(
      'The column width in points (minimum 5). Set widthType to FIXED_WIDTH in the same update. Docs rejects width without widthType.',
    ),
});

export type TableColumnProperties = z.infer<typeof TableColumnProperties>;
