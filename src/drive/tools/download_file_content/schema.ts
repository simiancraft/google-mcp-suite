import { z } from 'zod';

export const schema = {
  input: z.strictObject({
    fileId: z.string().describe('The ID of the file to retrieve.'),
    exportMimeType: z
      .string()
      .optional()
      .describe(
        'For Google native files, the MIME type to export the file to, ignored otherwise. ' +
          'Defaults to text if not specified.',
      ),
    revisionId: z
      .string()
      .optional()
      .describe(
        'Download a specific blob revision marked Keep Forever. Omit for the latest version. ' +
          'Google native files support only the latest export.',
      ),
  }),
  output: z.object({
    id: z.string().describe('The id of the file that was fetched.'),
    title: z.string().optional().describe('The title of the file.'),
    mimeType: z.string().optional().describe('The mime type of the content returned.'),
    content: z.string().describe('The base64 encoded content of the file.'),
  }),
};
