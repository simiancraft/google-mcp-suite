import type { sheets_v4 } from '@googleapis/sheets';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import type { schema } from './schema.js';

/**
 * The tool's four coordinates are the REST request's `range`, flattened; the
 * handler nests them again and sends the one request. The two refusals are
 * the ones `rest_insert_dimension` makes for the same request: an empty or
 * reversed span inserts nothing, and the page rules out inheriting from
 * before the first dimension.
 */
export async function handler(
  sheets: sheets_v4.Sheets,
  {
    spreadsheetId,
    sheetId,
    dimension,
    startIndex,
    endIndex,
    inheritFromBefore,
  }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  if (endIndex <= startIndex) {
    throw new Error(
      'endIndex must be greater than startIndex; the count inserted is endIndex - startIndex.',
    );
  }
  if (inheritFromBefore === true && startIndex === 0) {
    throw new Error(
      'inheritFromBefore cannot be true when startIndex is 0; there is no dimension before the first.',
    );
  }
  const { data } = await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          insertDimension: forGoogle({
            range: { sheetId, dimension, startIndex, endIndex },
            inheritFromBefore,
          }),
        },
      ],
    },
  });
  return { content: { ...data } };
}
