import { z } from 'zod';

/**
 * A grant of access to a file: who (a user, group, domain, or anyone) holds
 * which role on it. The MCP toolset's projection of the REST `permissions`
 * resource; field docs use `.describe()` so they reach the wire JSON Schema
 * an MCP client reads.
 *
 * @see https://developers.google.com/workspace/drive/api/guides/manage-sharing
 */
export const Permission = z.object({
  role: z
    .enum(['owner', 'organizer', 'fileOrganizer', 'writer', 'commenter', 'reader'])
    .optional()
    .describe(
      'The role of the grantee for the file. The possible roles include: owner, organizer, fileOrganizer, writer, commenter, reader.',
    ),
  displayName: z
    .string()
    .optional()
    .describe("Output only. The 'pretty' name of the value of the permission."),
  type: z
    .enum(['user', 'group', 'domain', 'anyone'])
    .optional()
    .describe('The type of the grantee. Supported values include: user, group, domain, anyone.'),
  emailAddress: z
    .string()
    .optional()
    .describe('The email address of the user or group to which this permission refers.'),
  view: z
    .enum(['published', 'metadata'])
    .optional()
    .describe(
      'Specifies the view to which this permission applies, if any. Supported values include: published, metadata.',
    ),
});

export type Permission = z.infer<typeof Permission>;

/** REST methods also expose the ID needed to change a grant and its inheritance. */
export const RestPermission = Permission.extend({
  id: z.string().optional().describe('The opaque ID of the grantee.'),
  domain: z.string().optional().describe('The domain receiving access.'),
  allowFileDiscovery: z
    .boolean()
    .optional()
    .describe('Whether domain or anyone access makes the file searchable.'),
  pendingOwner: z
    .boolean()
    .optional()
    .describe('Whether this user is awaiting ownership outside a shared drive.'),
  expirationTime: z
    .string()
    .optional()
    .describe(
      'When user or group access expires, in RFC 3339 format. Must be in the future and within one year.',
    ),
  deleted: z.boolean().optional().describe('Whether the user or group account was deleted.'),
  inheritedPermissionsDisabled: z
    .boolean()
    .optional()
    .describe('Whether access is limited to organizers, owners, and direct grantees.'),
  permissionDetails: z
    .array(
      z.object({
        permissionType: z
          .string()
          .optional()
          .describe('The source of access, such as file or member.'),
        inherited: z.boolean().optional().describe('Whether this grant is inherited.'),
        inheritedFrom: z
          .string()
          .optional()
          .describe('The shared drive item ID from which access was inherited.'),
        role: Permission.shape.role,
      }),
    )
    .optional()
    .describe('Direct and inherited grants on this item.'),
});

export type RestPermission = z.infer<typeof RestPermission>;
