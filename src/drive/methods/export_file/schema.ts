import { z } from 'zod';
import { SavedFile } from '../../entities/SavedFile.js';
import { savePath } from '../../lib/save.js';

export const schema = {
  input: z.strictObject({
    fileId: z.string().describe('The ID of the file.'),
    mimeType: z
      .string()
      .describe(
        'Required. The MIME type of the format requested for this export. For a list of ' +
          'supported MIME types, see Export MIME types for Google Workspace documents ' +
          '(https://developers.google.com/workspace/drive/api/guides/ref-export-formats).',
      ),
    savePath,
  }),
  output: SavedFile,
};
