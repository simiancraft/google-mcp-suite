import { z } from 'zod';
import { DownloadOperation } from '../../entities/DownloadOperation.js';
import { downloadSavePath } from '../../lib/download.js';

export const schema = {
  input: z.strictObject({
    name: z
      .string()
      .min(1)
      .describe('The name of the operation resource: the `name` a download_file result returned.'),
    savePath: downloadSavePath,
  }),
  output: DownloadOperation,
};
