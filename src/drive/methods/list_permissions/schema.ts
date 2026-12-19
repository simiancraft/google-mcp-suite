import { z } from 'zod';
import { RestPermission } from '../../entities/Permission.js';

export const schema = {
  input: z.strictObject({
    fileId: z.string().describe('The ID of the file or shared drive.'),
    useDomainAdminAccess: z
      .boolean()
      .optional()
      .describe(
        'Act as a domain administrator when fileId identifies a shared drive in your domain.',
      ),
    pageSize: z.number().int().optional().describe('Maximum permissions per page.'),
    pageToken: z.string().optional().describe('The nextPageToken from the previous page.'),
    includePermissionsForView: z
      .literal('published')
      .optional()
      .describe('Include permissions for the published view.'),
  }),
  output: z.object({
    permissions: z.array(RestPermission).describe('The permissions on this page.'),
    nextPageToken: z
      .string()
      .optional()
      .describe('Token for the next page, absent on the last page.'),
  }),
};
