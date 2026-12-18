import type { sheets_v4 } from '@googleapis/sheets';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { projectSpreadsheet } from '../../lib/spreadsheet.js';
import type { schema } from './schema.js';

export async function handler(
  sheets: sheets_v4.Sheets,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await sheets.spreadsheets.get(
    forGoogle({ spreadsheetId: args.spreadsheetId, commentsViewMode: args.commentsViewMode }),
  );
  return projectSpreadsheet(data, args.commentsViewMode === 'COMMENTS_VIEW_MODE_INCLUDED');
}
