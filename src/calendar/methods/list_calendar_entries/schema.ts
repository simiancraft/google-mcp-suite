import { z } from 'zod';
import { AclRole } from '../../entities/AclRole.js';
import { CalendarListEntry } from '../../entities/CalendarListEntry.js';

// Incremental sync (syncToken and nextSyncToken) is deferred to issue #21.
export const schema = {
  input: z.strictObject({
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
  }),
};
