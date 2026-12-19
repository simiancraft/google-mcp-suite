import { isAbsolute } from 'node:path';
import { z } from 'zod';

export const schema = {
  input: z.strictObject({
    messageId: z.string().describe('The id of the message the attachment belongs to.'),
    attachmentId: z.string().describe('The id of the attachment (from a message part).'),
    savePath: z
      .string()
      .min(1)
      .refine(isAbsolute, 'must be an absolute path')
      .optional()
      .describe(
        'Absolute filesystem path, as this server process sees it (e.g. a WSL /mnt/... path), ' +
          'to write the decoded attachment bytes to. When set, the bytes are written to disk and ' +
          '`data` is omitted from the response (no large base64 payload); `path` is returned instead. ' +
          'Parent directories are created if missing. ' +
          "Paths inside the suite's config directory are refused, and with GOOGLE_MCP_FILES_DIR set, " +
          'the path must be inside that directory.',
      ),
  }),
  output: z.object({
    attachmentId: z.string().describe('The id of the downloaded attachment.'),
    size: z.number().describe('The decoded size in bytes.'),
    data: z
      .string()
      .optional()
      .describe(
        'The attachment bytes, base64url-encoded (as Gmail returns them). Omitted when savePath was set.',
      ),
    path: z
      .string()
      .optional()
      .describe(
        'The path the attachment bytes were written to, with symlinks resolved. Present only when savePath was set.',
      ),
  }),
};
