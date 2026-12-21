import type { sheets_v4 } from '@googleapis/sheets';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import type { schema } from './schema.js';

export async function handler(
  sheets: sheets_v4.Sheets,
  {
    spreadsheetId,
    includeGridData,
    fields,
    ranges,
    commentsIncluded,
  }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  // The tool's mask is a list of paths and REST's is one comma-separated
  // string. An empty list is no mask: a repeated field with no entries is
  // the same message as one that omits it. A mask goes to REST as given:
  // REST ignores includeGridData beside one, and no comment paths are added.
  const { data } = await sheets.spreadsheets.get(
    forGoogle({
      spreadsheetId,
      includeGridData,
      ranges,
      fields: fields?.length ? fields.join(',') : undefined,
      commentsViewMode: commentsIncluded ? 'COMMENTS_VIEW_MODE_INCLUDED' : undefined,
    }),
  );
  return { content: { ...data } };
}
