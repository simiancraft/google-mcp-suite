import { constants } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { permittedFilePath } from '../../../auth/files.js';
import { assertWithinCap, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import type { schema } from './schema.js';

/** `writeFile`'s default flags (`'w'`), refusing a symlink at the path itself. */
const WRITE_NO_FOLLOW =
  constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW;

export async function handler(
  gmail: gmail_v1.Gmail,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  // Check the destination before calling Gmail: a refused path fails without
  // a network round trip. The resolved path is the one written and returned.
  const target = args.savePath === undefined ? undefined : await permittedFilePath(args.savePath);
  const { data } = await gmail.users.messages.attachments.get({
    userId: 'me',
    messageId: args.messageId,
    id: args.attachmentId,
  });
  // The same ceiling Drive's content tools enforce; Gmail's own attachment
  // maximum sits at the boundary, so this is symmetry, not a new policy.
  const size = data.size ?? 0;
  assertWithinCap(size, {
    limit: MAX_DOWNLOAD_BYTES,
    subject: 'Attachment',
    action: 'base64 transfers',
  });
  const base64url = data.data ?? '';

  // Disk path: decode and write the bytes, returning the path instead of a
  // large base64 string, so a caller can persist an attachment without
  // buffering it through the conversation as text.
  if (target !== undefined) {
    const bytes = Buffer.from(base64url, 'base64url');
    await mkdir(dirname(target), { recursive: true });
    // O_NOFOLLOW: a symlink placed at the checked path after the check fails
    // the open instead of redirecting the write.
    const file = await open(target, WRITE_NO_FOLLOW);
    try {
      await file.writeFile(bytes);
    } finally {
      await file.close();
    }
    return {
      attachmentId: args.attachmentId,
      size: bytes.byteLength,
      path: target,
    };
  }

  return {
    attachmentId: args.attachmentId,
    size,
    data: base64url,
  };
}
