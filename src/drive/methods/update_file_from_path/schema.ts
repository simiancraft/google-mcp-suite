import { z } from 'zod';
import { File } from '../../entities/File.js';
import { isGoogleNative } from '../../lib/content.js';
import { uploadPath } from '../../lib/upload.js';

export const schema = {
  input: z.strictObject({
    fileId: z.string().min(1).describe('The ID of the file whose content is replaced.'),
    path: uploadPath,
    mimeType: z
      .string()
      .regex(/^[\w.+-]+\/[\w.+-]+$/, 'must be a type/subtype MIME type, without parameters')
      // MIME types are case-insensitive (RFC 2045), so the prefix is matched in lower case.
      .refine(
        (mimeType) => !isGoogleNative(mimeType.toLowerCase()),
        'must not be a Google Workspace type',
      )
      .optional()
      .describe(
        'The MIME type of the new file data, sent to Drive as its content type. When ' +
          'omitted, the file keeps the MIME type it has now. When given, Drive sets the ' +
          "file's MIME type from it: a different type such as text/csv replaces the current " +
          'one; application/octet-stream does not, and the file keeps its type. The content ' +
          'is stored as uploaded, never converted to a Google Workspace type.',
      ),
  }),
  output: File,
};
