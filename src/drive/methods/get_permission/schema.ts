import { z } from 'zod';
import { RestPermission } from '../../entities/Permission.js';

export const schema = {
  input: z.strictObject({
    fileId: z.string().describe('The ID of the file or shared drive.'),
    permissionId: z.string().describe('The permission ID returned by list_permissions.'),
    useDomainAdminAccess: z
      .boolean()
      .optional()
      .describe(
        'Act as a domain administrator when fileId identifies a shared drive in your domain.',
      ),
  }),
  output: RestPermission,
};
