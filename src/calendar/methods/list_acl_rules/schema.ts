import { z } from 'zod';
import { AclRule } from '../../entities/AclRule.js';

export const schema = {
  input: z
    .strictObject({
      calendarId: z
        .string()
        .optional()
        .describe(
          "The calendar ID whose access control rules to list. The default is the user's primary calendar.",
        ),
      maxResults: z
        .number()
        .int()
        .min(1)
        .max(250)
        .optional()
        .describe('Maximum number of rules returned on one result page (default 100, max 250).'),
      pageToken: z.string().optional().describe('Token specifying which result page to return.'),
      showDeleted: z
        .boolean()
        .optional()
        .describe(
          'Whether to include deleted rules in the result. Deleted rules are represented by a role of none. The default is false. Changes since a sync token always include deleted rules.',
        ),
      syncToken: z
        .string()
        .optional()
        .describe(
          'The nextSyncToken from the last page of the previous read, to list only rules changed since then. Leave showDeleted unset or true.',
        ),
    })
    .refine((args) => args.syncToken === undefined || args.showDeleted !== false, {
      message: 'Omit showDeleted or set it to true when using syncToken.',
      path: ['showDeleted'],
    }),
  output: z.object({
    rules: z.array(AclRule).describe("The rules on the calendar's access control list."),
    nextPageToken: z
      .string()
      .optional()
      .describe('Token used to access the next page of this result.'),
    nextSyncToken: z
      .string()
      .optional()
      .describe('Token from the last page to use as syncToken on the next read.'),
  }),
};
