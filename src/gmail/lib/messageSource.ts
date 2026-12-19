import { open } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { permittedFilePath } from '../../auth/files.js';
import { assertWithinCap, capLabel, MAX_DOWNLOAD_BYTES } from '../../lib/limits.js';
import { base64url } from './base64url.js';
import { MAX_STORED_MESSAGE_BYTES } from './limits.js';

export const messageSource = z
  .strictObject({
    raw: base64url
      .optional()
      .describe(
        `Whole RFC 822 message, base64url encoded, up to ${capLabel(MAX_DOWNLOAD_BYTES)} decoded. Omit when using path.`,
      ),
    path: z
      .string()
      .min(1)
      .refine(isAbsolute, 'must be an absolute path')
      .optional()
      .describe(
        `Absolute path on this server to a whole RFC 822 message file up to ${capLabel(MAX_STORED_MESSAGE_BYTES)}. Omit when using raw. ` +
          "Paths inside the suite's config directory are refused, and with GOOGLE_MCP_FILES_DIR set, " +
          'the path must be inside that directory.',
      ),
  })
  .refine(({ raw, path }) => (raw === undefined) !== (path === undefined), {
    message: 'Supply exactly one of raw or path.',
  });

const uploadCap = {
  limit: MAX_STORED_MESSAGE_BYTES,
  subject: 'RFC 822 message file',
  action: 'message file uploads',
};

/**
 * The media upload for `path`, opened at the path `permittedFilePath`
 * resolves (never the suite's credentials; inside `GOOGLE_MCP_FILES_DIR` when
 * set); undefined for `raw`, which travels in the JSON body.
 */
export async function messageMedia({ raw, path }: z.infer<typeof messageSource>) {
  if (path === undefined) {
    if (raw === undefined) throw new Error('Supply exactly one of raw or path.');
    assertWithinCap(Buffer.byteLength(raw, 'base64url'), {
      limit: MAX_DOWNLOAD_BYTES,
      subject: 'RFC 822 message',
      action: 'decoded raw transfers',
    });
    return undefined;
  }
  const file = await open(await permittedFilePath(path), 'r');
  try {
    const stats = await file.stat();
    if (!stats.isFile() || !stats.size)
      throw new Error(`Expected a nonempty regular message file at ${path}.`);
    assertWithinCap(stats.size, uploadCap);
    const bytes = await file.readFile();
    assertWithinCap(bytes.byteLength, uploadCap);
    return { mimeType: 'message/rfc822', body: Readable.from([bytes]) };
  } finally {
    await file.close();
  }
}
