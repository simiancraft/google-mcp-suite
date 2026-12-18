import type { sheets_v4 } from '@googleapis/sheets';
import type { z } from 'zod';
import { applyRequest } from '../../lib/requests.js';
import { schema } from './schema.js';

export async function handler(
  sheets: sheets_v4.Sheets,
  { spreadsheetId, commentId, content }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const reply = await applyRequest(sheets, spreadsheetId, {
    addCommentReply: { commentId, post: { content } },
  });
  const created = reply.addCommentReply?.post;
  if (!created) throw new Error('Google returned no reply post for add_comment_reply.');
  return schema.output.parse(created);
}
