import type { sheets_v4 } from '@googleapis/sheets';
import type { z } from 'zod';
import type { schema } from './schema.js';

/**
 * The same REST call as the `copy_sheet` method, returned whole: `content` is
 * the new sheet's SheetProperties as REST sent it, where the method returns
 * the curated projection at the top level.
 */
export async function handler(
  sheets: sheets_v4.Sheets,
  { spreadsheetId, sheetId, destinationSpreadsheetId }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await sheets.spreadsheets.sheets.copyTo({
    spreadsheetId,
    sheetId,
    requestBody: { destinationSpreadsheetId },
  });
  return { content: { ...data } };
}
