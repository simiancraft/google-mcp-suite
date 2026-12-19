import { z } from 'zod';
import { File } from '../../entities/File.js';

export const schema = {
  input: z.strictObject({
    fileId: z.string().describe('The ID of the file to copy.'),
    name: z.string().optional().describe('The name of the copy.'),
    parents: z
      .array(z.string())
      .length(1)
      .optional()
      .describe(
        'The ID of the single parent folder for the copy. If omitted, the copy inherits a discoverable parent of the original file.',
      ),
  }),
  output: File,
};
