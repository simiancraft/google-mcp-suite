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
          "given, Drive sets the file's MIME type from it: a different type such as " +
          'text/csv replaces the current one. When omitted, or given as ' +
          'application/octet-stream, a file of any other type keeps its type, while a file ' +
          'whose type is application/octet-stream gets the type Drive detects from the new ' +
          'bytes when it recognizes them (seen for PNG, PDF, GIF, and HTML content) and ' +
          'stays application/octet-stream when it does not. The mimeType in the result is ' +
          'the type the file has afterwards. The content is stored as uploaded, never ' +
          'converted to a Google Workspace type.',
      ),
  }),
  output: File,
};
