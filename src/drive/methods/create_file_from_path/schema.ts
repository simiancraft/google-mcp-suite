import { z } from 'zod';
import { File } from '../../entities/File.js';
import { isGoogleNative } from '../../lib/content.js';
import { uploadPath } from '../../lib/upload.js';

export const schema = {
  input: z.strictObject({
    path: uploadPath,
    name: z
      .string()
      .min(1)
      .optional()
      .describe(
        "The name of the file. This isn't necessarily unique within a folder. " +
          'Defaults to the basename of `path`.',
      ),
    mimeType: z
      .string()
      .regex(/^[\w.+-]+\/[\w.+-]+$/, 'must be a type/subtype MIME type, without parameters')
      .refine((mimeType) => !isGoogleNative(mimeType), 'must not be a Google Workspace type')
      .optional()
      .describe(
        'The MIME type of the file data. Drive assigns one when omitted, which may be ' +
          'application/octet-stream. The file is stored as uploaded, never converted to a ' +
          'Google Workspace type.',
      ),
    parents: z
      .array(z.string().min(1))
      .length(1)
      .optional()
      .describe(
        'The ID of the parent folder containing the file. A file can only have one parent ' +
          "folder; specifying multiple parents isn't supported. If not specified, the file is " +
          "placed directly in the user's My Drive folder.",
      ),
    description: z.string().optional().describe('A short description of the file.'),
  }),
  output: File,
};
