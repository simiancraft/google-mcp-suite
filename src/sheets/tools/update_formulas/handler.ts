import type { sheets_v4 } from '@googleapis/sheets';
import type { z } from 'zod';
import type { schema } from './schema.js';

/**
 * The tool takes no input option, and REST refuses a write without one.
 * USER_ENTERED is the one option under which `spreadsheets.values.update`
 * evaluates a string starting with `=`; RAW would store the formula as text.
 */
export async function handler(
  sheets: sheets_v4.Sheets,
  { spreadsheetId, range, formulas }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await sheets.spreadsheets.values.update({
    spreadsheetId,
    range,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: formulas },
  });
  return { content: { ...data } };
}
