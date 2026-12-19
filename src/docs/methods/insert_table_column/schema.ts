import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { TableCellLocation } from '../../entities/TableCellLocation.js';

export const schema = {
  input: z.strictObject({
    ...BatchUpdateInput.shape,
    tableCellLocation: TableCellLocation.describe(
      'The reference table cell location from which columns will be inserted. A new column will be inserted to the left (or right) of the column where the reference cell is.',
    ),
    insertRight: z
      .boolean()
      .describe(
        'Whether to insert the new column to the right of the reference cell location: true inserts to the right, false inserts to the left.',
      ),
  }),
  output: BatchUpdateReceipt,
};
