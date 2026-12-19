import type { sheets_v4 } from '@googleapis/sheets';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { toGoogleDataFilter } from '../../lib/filters.js';
import { projectSpreadsheet, spreadsheetFields } from '../../lib/spreadsheet.js';
import type { schema } from './schema.js';

export async function handler(
  sheets: sheets_v4.Sheets,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const includeGridData = args.includeGridData === true;
  const { data } = await sheets.spreadsheets.getByDataFilter({
    spreadsheetId: args.spreadsheetId,
    // A fields selection overrides the body's includeGridData flag, so the mask decides whether cells return.
    fields: spreadsheetFields(false, includeGridData),
    requestBody: forGoogle({
      dataFilters: args.dataFilters.map(toGoogleDataFilter),
      includeGridData: args.includeGridData,
    }),
  });
  return projectSpreadsheet(data, false, includeGridData);
}
