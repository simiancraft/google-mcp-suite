import type { sheets_v4 } from '@googleapis/sheets';
import type { z } from 'zod';
import type { schema } from './schema.js';

/**
 * The tool takes no input option, and REST refuses an append without one.
 * RAW stores every value as given, the option `update_values` sends for the
 * same reason: a string starting with `=` stays text. The tool takes no
 * insertion option either, so none is sent and REST applies its own default,
 * which the reference does not name; `rest_append_values` takes the option.
 */
export async function handler(
  sheets: sheets_v4.Sheets,
  { spreadsheetId, range, values }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await sheets.spreadsheets.values.append({
    spreadsheetId,
    range,
    valueInputOption: 'RAW',
    requestBody: { values },
  });
  return { content: { ...data } };
}
