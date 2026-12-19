import { z } from 'zod';

export const schema = {
  input: z.strictObject({
    driveId: z
      .string()
      .optional()
      .describe(
        'The ID of the shared drive for which the starting pageToken for listing future ' +
          'changes from that shared drive will be returned.',
      ),
  }),
  output: z.object({
    startPageToken: z
      .string()
      .optional()
      .describe(
        "The starting page token for listing future changes. The page token doesn't expire. " +
          'This server does not store it; keep it and pass it to list_changes as pageToken.',
      ),
  }),
};
