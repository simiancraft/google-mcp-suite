import { z } from 'zod';
import { CellDataReadout } from './CellDataReadout.js';

/**
 * Data in the grid: one block of cells, located by its first row and
 * column. A read returns one block per requested range, in request order,
 * or one block for the whole sheet when no range is requested. A curated
 * projection of the REST `GridData`: the row and column metadata are not
 * carried.
 *
 * @see https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/sheets#GridData
 */
export const GridData = z.object({
  startRow: z.number().int().describe('The first row this block refers to, zero-based.'),
  startColumn: z.number().int().describe('The first column this block refers to, zero-based.'),
  rowData: z
    .array(
      z.object({
        values: z
          .array(CellDataReadout)
          .optional()
          .describe(
            'The cells in the row, one per column, starting with the column in startColumn; an empty cell is an empty object. Absent for a row with no cells.',
          ),
      }),
    )
    .optional()
    .describe(
      'The data in the grid, one entry per row, starting with the row in startRow; a blank row keeps its entry so later rows keep their position.',
    ),
});

export type GridData = z.infer<typeof GridData>;
