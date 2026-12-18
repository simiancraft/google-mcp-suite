import { z } from 'zod';
import { File } from '../../entities/File.js';
import { includeRichMetadata, metadataOptions } from '../metadata.js';

export const schema = {
  input: metadataOptions.safeExtend({
    fileId: z.string().describe('The ID of the file to retrieve.'),
    includeRichMetadata,
  }),
  output: File,
};
