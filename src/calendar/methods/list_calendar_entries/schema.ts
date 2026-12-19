import { z } from 'zod';
import { AclRole } from '../../entities/AclRole.js';
import { CalendarListEntry } from '../../entities/CalendarListEntry.js';

export const schema = {
  input: z
    .strictObject({
      maxResults: z
        .number()
        .int()
        .min(1)
        .max(250)
        .optional()
        .describe('Maximum number of entries returned on one result page (default 100, max 250).'),
      minAccessRole: AclRole.exclude(['none'])
        .optional()
        .describe(
          'Minimum access role the user has on the returned calendars. Defaults to no restriction.',
        ),
      pageToken: z.string().optional().describe('Token specifying which result page to return.'),
      showDeleted: z
        .boolean()
        .optional()
        .describe('Include deleted calendar list entries. Defaults to false.'),
      showHidden: z.boolean().optional().describe('Include hidden entries. Defaults to false.'),
      showOwnOrganizationOnly: z
        .boolean()
        .optional()
        .describe(
          "Only include calendars from the user's organization (Google Workspace only). Defaults to false.",
        ),
      syncToken: z
        .string()
        .optional()
        .describe(
          'The nextSyncToken from the previous final page. Returns only entries changed since then, always including hidden and deleted ones. Omit minAccessRole and showOwnOrganizationOnly, and leave showDeleted and showHidden unset or true.',
        ),
    })
    .refine((args) => args.syncToken === undefined || args.minAccessRole === undefined, {
      message: 'Omit minAccessRole when using syncToken.',
      path: ['minAccessRole'],
    })
    .refine((args) => args.syncToken === undefined || args.showOwnOrganizationOnly === undefined, {
      message: 'Omit showOwnOrganizationOnly when using syncToken.',
      path: ['showOwnOrganizationOnly'],
    })
    .refine((args) => args.syncToken === undefined || args.showDeleted !== false, {
      message: 'Omit showDeleted or set it to true when using syncToken.',
      path: ['showDeleted'],
    })
    .refine((args) => args.syncToken === undefined || args.showHidden !== false, {
      message: 'Omit showHidden or set it to true when using syncToken.',
      path: ['showHidden'],
    }),
  output: z.object({
    entries: z
      .array(
        CalendarListEntry.extend({
          deleted: z
            .boolean()
            .optional()
            .describe("Whether this entry was removed from the user's calendar list."),
        }),
      )
      .describe("Entries on the user's calendar list."),
    nextPageToken: z
      .string()
      .optional()
      .describe('Token used to access the next page of this result.'),
    nextSyncToken: z
      .string()
      .optional()
      .describe('Token from the final page to use as syncToken on the next read.'),
  }),
};
