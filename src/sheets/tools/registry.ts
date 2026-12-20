import type { sheets_v4 } from '@googleapis/sheets';
import type { AnyOperation } from '../../lib/operation.js';
import { get_spreadsheet } from './get_spreadsheet/index.js';
import { update_spreadsheet } from './update_spreadsheet/index.js';

export const tools = { get_spreadsheet, update_spreadsheet } satisfies Record<
  string,
  AnyOperation<sheets_v4.Sheets>
>;
