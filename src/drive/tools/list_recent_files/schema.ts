import { z } from 'zod';
import { File } from '../../entities/File.js';
import { metadataOptions } from '../metadata.js';

export const schema = {
  input: metadataOptions.safeExtend({
    orderBy: z
      .string()
      .optional()
      .describe(
        "The sort order for the files. recency: most recent timestamp from the file's " +
          'date-time fields; lastModified: last time the file was modified by anyone; ' +
          'lastModifiedByMe: last time the file was modified by the user. Missing or unsupported values default to recency.',
      ),
    pageToken: z.string().optional().describe('The page token to use for pagination.'),
    pageSize: z
      .number()
      .int()
      .optional()
      .describe('The maximum number of files to return. Defaults to 10.'),
  }),
  output: z.object({
    files: z.array(File).describe('The list of files.'),
    nextPageToken: z.string().optional().describe('The next page token.'),
  }),
};
