import { z } from 'zod';
import { Setting } from '../../entities/Setting.js';

export const schema = {
  input: z.strictObject({
    maxResults: z
      .number()
      .int()
      .max(250)
      .optional()
      .describe('Maximum number of settings returned on one result page (default 100, max 250).'),
    pageToken: z.string().optional().describe('Token specifying which result page to return.'),
    syncToken: z
      .string()
      .optional()
      .describe(
        'Pass nextSyncToken from the last page of the previous read to list only settings changed since then.',
      ),
  }),
  output: z.object({
    settings: z.array(Setting).describe('The user settings.'),
    nextPageToken: z
      .string()
      .optional()
      .describe('Token used to access the next page of this result.'),
    nextSyncToken: z
      .string()
      .optional()
      .describe('Token returned on the last page for the next incremental sync.'),
  }),
};
