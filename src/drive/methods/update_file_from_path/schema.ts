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
      .refine((mimeType) => !isGoogleNative(mimeType), 'must not be a Google Workspace type')
      .optional()
      .describe(
        'The MIME type of the new file data. Defaults to the MIME type the file has now. ' +
          'The content is stored as uploaded, never converted to a Google Workspace type.',
      ),
  }),
  output: File,
};
