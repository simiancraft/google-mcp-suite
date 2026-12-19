import type { sheets_v4 } from '@googleapis/sheets';
import type { z } from 'zod';
import { applyRequest } from '../../lib/requests.js';
import { schema } from './schema.js';

export async function handler(
  sheets: sheets_v4.Sheets,
  { spreadsheetId, coordinate, content }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const reply = await applyRequest(sheets, spreadsheetId, {
    insertComment: { coordinate, content },
  });
  const created = reply.insertComment?.commentThread;
  if (!created) throw new Error('Google returned no comment thread for insert_comment.');
  return schema.output.parse(created);
}
