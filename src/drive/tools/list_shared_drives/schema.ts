import { z } from 'zod';
import { SharedDriveMetadata } from '../../entities/SharedDrive.js';

export const schema = {
  input: z.strictObject({
    pageSize: z
      .number()
      .int()
      .optional()
      .describe('Maximum number of shared drives to return per page.'),
    pageToken: z.string().optional().describe('Page token for shared drives.'),
    query: z.string().optional().describe('Query string for searching shared drives.'),
  }),
  output: z.object({
    sharedDrives: z.array(SharedDriveMetadata).describe('The list of shared drives.'),
    nextPageToken: z
      .string()
      .optional()
      .describe(
        'The page token for the next page of shared drives. This will be absent if the end ' +
          'of the list has been reached.',
      ),
  }),
};
