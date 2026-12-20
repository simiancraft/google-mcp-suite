import type { sheets_v4 } from '@googleapis/sheets';
import type { z } from 'zod';
import type { schema } from './schema.js';

/**
 * The tool takes no input option, and REST refuses a write without one. RAW
 * stores every value as given, which is what keeps this tool the literal
 * half of the pair: a string starting with `=` stays text, and a formula goes
 * through `update_formulas`.
 */
export async function handler(
  sheets: sheets_v4.Sheets,
  { spreadsheetId, range, values }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await sheets.spreadsheets.values.update({
    spreadsheetId,
    range,
    valueInputOption: 'RAW',
    requestBody: { values },
  });
  return { content: { ...data } };
}
