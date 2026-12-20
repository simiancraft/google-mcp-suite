import type { sheets_v4 } from '@googleapis/sheets';
import type { z } from 'zod';
import { type ForGoogle, forGoogle } from '../../../lib/optionality.js';
import type { WriteControl } from '../../entities/WriteControl.js';
import type { schema } from './schema.js';

/**
 * The batchUpdate body with the one field the installed client's type lacks.
 * The client serializes `requestBody` as given, so `writeControl` reaches the
 * endpoint, which parses it (an unknown member is refused by name).
 */
type RequestBody = sheets_v4.Schema$BatchUpdateSpreadsheetRequest & {
  writeControl?: ForGoogle<WriteControl>;
};

export async function handler(
  sheets: sheets_v4.Sheets,
  { spreadsheetId, requests, writeControl }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const requestBody: RequestBody = {
    requests,
    ...(writeControl && { writeControl: forGoogle(writeControl) }),
  };
  const { data } = await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody });
  return { content: { ...data } };
}
