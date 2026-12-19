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
    sendNotificationEmail: z
      .boolean()
      .optional()
      .describe(
        'Email users or groups by default. Omit for domain or anyone access. Cannot be disabled for ownership transfers.',
      ),
    emailMessage: z
      .string()
      .optional()
      .describe('Plain text to include in the notification email.'),
    moveToNewOwnersRoot: z
      .boolean()
      .optional()
      .describe(
        "Move the item to the new owner's My Drive root and remove existing parents on transfer.",
      ),
    transferOwnership: z
      .boolean()
      .optional()
      .describe(
        'Set true to acknowledge transferring ownership to this user and demoting the current owner to writer.',
      ),
    type: RestPermission.shape.type
      .unwrap()
      .describe('The grantee type. Supply emailAddress for user or group, or domain for domain.'),
    emailAddress: RestPermission.shape.emailAddress,
    domain: RestPermission.shape.domain,
    role: RestPermission.shape.role
      .unwrap()
      .describe('The role to grant. The owner role requires transferOwnership.'),
    allowFileDiscovery: RestPermission.shape.allowFileDiscovery,
    expirationTime: RestPermission.shape.expirationTime,
    pendingOwner: RestPermission.shape.pendingOwner,
  }),
  output: RestPermission,
};
