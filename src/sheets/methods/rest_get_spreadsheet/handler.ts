import type { sheets_v4 } from '@googleapis/sheets';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { projectSpreadsheet, spreadsheetFields } from '../../lib/spreadsheet.js';
import type { schema } from './schema.js';

export async function handler(
  sheets: sheets_v4.Sheets,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const includeComments = args.commentsViewMode === 'COMMENTS_VIEW_MODE_INCLUDED';
  const includeGridData = args.includeGridData === true;
  // A fields selection overrides includeGridData, so the mask decides whether
  // cells are returned; the flag is forwarded only to keep the request honest.
  const { data } = await sheets.spreadsheets.get(
    forGoogle({
      spreadsheetId: args.spreadsheetId,
      ranges: args.ranges,
      includeGridData: args.includeGridData,
      commentsViewMode: args.commentsViewMode,
      fields: spreadsheetFields(includeComments, includeGridData),
    }),
  );
  return projectSpreadsheet(data, includeComments, includeGridData);
}
