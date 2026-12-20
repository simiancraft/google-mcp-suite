import { z } from 'zod';
import { DownloadOperation } from '../../entities/DownloadOperation.js';
import { downloadSavePath } from '../../lib/download.js';

export const schema = {
  input: z.strictObject({
    fileId: z.string().describe('Required. The ID of the file to download.'),
    mimeType: z
      .string()
      .optional()
      .describe(
        'Optional. The MIME type the file should be downloaded as. This field can only be set ' +
          'when downloading Google Workspace documents. For a list of supported MIME types, see ' +
          'Export MIME types for Google Workspace documents ' +
          '(https://developers.google.com/workspace/drive/api/guides/ref-export-formats). If ' +
          'not set, a Google Workspace document is downloaded with a default MIME type. The ' +
          'default MIME type might change in the future.',
      ),
    revisionId: z
      .string()
      .optional()
      .describe(
        'Optional. The revision ID of the file to download. This field can only be set when ' +
          'downloading blob files, Google Docs, and Google Sheets. Returns `INVALID_ARGUMENT` ' +
          'if downloading a specific revision on the file is unsupported.',
      ),
    savePath: downloadSavePath,
  }),
  output: DownloadOperation,
};
