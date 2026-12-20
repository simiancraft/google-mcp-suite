import type { sheets_v4 } from '@googleapis/sheets';
import type { AnyOperation } from '../../lib/operation.js';
import { append_values } from './append_values/index.js';
import { batch_clear_values } from './batch_clear_values/index.js';
import { copy_sheet_to_another_spreadsheet } from './copy_sheet_to_another_spreadsheet/index.js';
import { get_spreadsheet } from './get_spreadsheet/index.js';
import { get_values } from './get_values/index.js';
import { insert_dimension } from './insert_dimension/index.js';
import { update_formulas } from './update_formulas/index.js';
import { update_spreadsheet } from './update_spreadsheet/index.js';
import { update_values } from './update_values/index.js';

/**
 * MCP-sourced operations, from
 * `developers.google.com/workspace/sheets/api/reference/mcp`, in the order
 * Google's toolset lists them.
 */
export const tools = {
  get_values,
  get_spreadsheet,
  update_spreadsheet,
  update_values,
  update_formulas,
  insert_dimension,
  append_values,
  batch_clear_values,
  copy_sheet_to_another_spreadsheet,
} satisfies Record<string, AnyOperation<sheets_v4.Sheets>>;
