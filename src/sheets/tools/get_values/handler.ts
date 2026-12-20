import type { sheets_v4 } from '@googleapis/sheets';
import type { z } from 'zod';
import { projectValueRange } from '../../lib/values.js';
import type { schema } from './schema.js';

export async function handler(
  sheets: sheets_v4.Sheets,
  { spreadsheetId, range }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await sheets.spreadsheets.values.get({ spreadsheetId, range });
  const read = projectValueRange(data);
  return { range: read.range, values: read.values };
}
