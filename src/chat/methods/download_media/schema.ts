import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { capLabel, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { MAX_MEDIA_BYTES } from '../../lib/limits.js';

export const schema = {
  input: z.strictObject({
    resourceName: z
      .string()
      .min(1)
      .describe(
        "Name of the media that is being downloaded: an attachment's attachmentDataRef.resourceName, " +
          'not the attachment resource name spaces/{space}/messages/{message}/attachments/{attachment}.',
      ),
    savePath: z
      .string()
      .min(1)
      .refine(isAbsolute, 'must be an absolute path')
      .optional()
      .describe(
        'Absolute filesystem path, as this server process sees it (e.g. a WSL /mnt/... path), ' +
          `to write the media bytes to, up to ${capLabel(MAX_MEDIA_BYTES)}. When set, the bytes are written to disk and ` +
          '`data` is omitted from the response (no large base64 payload); `path` is returned instead. ' +
          'Parent directories are created if missing, and a file already at the path is replaced, ' +
          'but only once the whole media is written: a download that fails or exceeds the cap ' +
          'leaves the path as it was. ' +
          "Paths inside the suite's config directory are refused, and with GOOGLE_MCP_FILES_DIR set, " +
          'the path must be inside that directory.',
      ),
  }),
  output: z.object({
    resourceName: z.string().describe('Name of the downloaded media.'),
    size: z.number().describe('The size of the media in bytes.'),
    data: z
      .string()
      .optional()
      .describe(
        `The media bytes, base64-encoded, up to ${capLabel(MAX_DOWNLOAD_BYTES)} decoded. Omitted when savePath was set.`,
      ),
    path: z
      .string()
      .optional()
      .describe(
        'The path the media bytes were written to, with symlinks resolved. Present only when savePath was set.',
      ),
  }),
};
