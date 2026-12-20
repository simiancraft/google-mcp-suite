import { z } from 'zod';
import { File } from './File.js';
import { SharedDrive } from './SharedDrive.js';

/**
 * A change to a file or shared drive: one entry in the changes feed, which
 * reports the current state of each item that changed after a given page
 * token, oldest change first. A removal (deletion or loss of access) is an
 * entry with `removed` set and no `file` or `drive` state.
 *
 * @see https://developers.google.com/workspace/drive/api/guides/manage-changes
 */
export const Change = z.object({
  removed: z
    .boolean()
    .optional()
    .describe(
      'Whether the file or shared drive has been removed from this list of changes, for ' +
        'example by deletion or loss of access.',
    ),
  file: File.optional().describe(
    'The updated state of the file. Present if the type is file and the file has not been ' +
      'removed from this list of changes.',
  ),
  fileId: z.string().optional().describe('The ID of the file which has changed.'),
  time: z.string().optional().describe('The time of this change (RFC 3339 date-time).'),
  driveId: z
    .string()
    .optional()
    .describe('The ID of the shared drive associated with this change.'),
  changeType: z
    .enum(['file', 'drive'])
    .optional()
    .describe('The type of the change. Possible values are `file` and `drive`.'),
  drive: SharedDrive.optional().describe(
    'The updated state of the shared drive. Present if the changeType is drive, the user is ' +
      'still a member of the shared drive, and the shared drive has not been deleted.',
  ),
});

export type Change = z.infer<typeof Change>;
