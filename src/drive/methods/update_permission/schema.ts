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
    removeExpiration: z
      .boolean()
      .optional()
      .describe('Remove the expiration date from this grant.'),
    transferOwnership: z
      .boolean()
      .optional()
      .describe(
        'Set true to acknowledge transferring ownership to this user and demoting the current owner to writer.',
      ),
    role: RestPermission.shape.role,
    allowFileDiscovery: RestPermission.shape.allowFileDiscovery,
    expirationTime: RestPermission.shape.expirationTime,
    pendingOwner: RestPermission.shape.pendingOwner,
  }),
  output: RestPermission,
};
