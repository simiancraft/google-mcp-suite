import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { Location } from '../../entities/Location.js';
import { TableCellStyle } from '../../entities/TableCellStyle.js';
import { TableRange } from '../../entities/TableRange.js';
import { styleEditError, validStyleEdit } from '../../lib/styleMask.js';

export const schema = {
  input: z
    .strictObject({
      ...BatchUpdateInput.shape,
      tableRange: TableRange.optional().describe(
        'The table range representing the subset of the table to which the updates are applied. Exactly one of tableRange and tableStartLocation must be provided.',
      ),
      tableStartLocation: Location.optional().describe(
        'The location where the table starts in the document. When specified, the updates are applied to all the cells in the table. Exactly one of tableRange and tableStartLocation must be provided.',
      ),
      resetFields: z
        .array(TableCellStyle.keyof())
        .min(1)
        .optional()
        .describe(
          'Fields to reset to inherited or default values. Omit their values from tableCellStyle.',
        ),
      tableCellStyle: TableCellStyle.optional().describe(
        'The style to set on the table cells. When updating borders, if a cell shares a border with an adjacent cell, the corresponding border property of the adjacent cell is updated as well.',
      ),
    })
    .refine(
      (input) => (input.tableRange === undefined) !== (input.tableStartLocation === undefined),
      {
        message: 'Exactly one of tableRange and tableStartLocation must be provided.',
      },
    )
    .refine(({ tableCellStyle, resetFields }) => validStyleEdit(tableCellStyle, resetFields), {
      message: styleEditError,
    }),
  output: BatchUpdateReceipt,
};
