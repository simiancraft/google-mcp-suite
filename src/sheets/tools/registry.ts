import type { sheets_v4 } from '@googleapis/sheets';
import type { AnyOperation } from '../../lib/operation.js';

export const tools = {} satisfies Record<string, AnyOperation<sheets_v4.Sheets>>;
