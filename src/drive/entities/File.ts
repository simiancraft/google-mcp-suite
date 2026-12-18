import { z } from 'zod';

const canAddChildren = z
  .boolean()
  .optional()
  .describe('Whether the requester can add children to this folder.');

/**
 * A file in Drive: any content stored in Drive (a blob, a Google Workspace
 * document, a folder, or a shortcut), identified by an immutable id.
 *
 * Fields here are the MCP toolset's lossy `File` projection of the REST
 * `files` resource (`name` → `title`, `parents[0]` → `parentId`,
 * `owners[0].emailAddress` → `owner`, `webViewLink` → `viewUrl`, `size` →
 * `fileSize`, `capabilities.canAddChildren` → `canAddChildren`), plus
 * two additional REST fields used by methods (folderColorRgb and
 * copyRequiresWriterPermission). Only id is guaranteed by the projector.
 *
 * @see https://developers.google.com/workspace/drive/api/guides/about-files
 */
export const File = z.object({
  id: z.string().describe('The id of the file that was fetched.'),
  title: z.string().optional().describe('The title of the file.'),
  parentId: z.string().optional().describe('The (optional) id of the parent of the file.'),
  mimeType: z.string().optional().describe('The mime type of the file.'),
  fileSize: z.string().optional().describe('The size in bytes of the file.'),
  description: z.string().optional().describe('The description of the file.'),
  fileExtension: z
    .string()
    .optional()
    .describe(
      'The original file extension of the file, this is only populated for files with content stored in Drive.',
    ),
  contentSnippet: z
    .string()
    .optional()
    .describe(
      "Generated snippet about the content of the file. Computed by Google's hosted MCP " +
        'backend only; the Drive REST API serves no snippet, so this server never populates the field.',
    ),
  viewUrl: z.string().optional().describe('The URL to view the file.'),
  sharedWithMeTime: z
    .string()
    .optional()
    .describe('The time that the file was shared with the requester (RFC 3339 date-time).'),
  createdTime: z
    .string()
    .optional()
    .describe('The time that the file was created (RFC 3339 date-time).'),
  modifiedTime: z
    .string()
    .optional()
    .describe('The most recent time at which the file was modified (RFC 3339 date-time).'),
  viewedByMeTime: z
    .string()
    .optional()
    .describe(
      'The most recent time at which the file was viewed by requester (RFC 3339 date-time).',
    ),
  owner: z.string().optional().describe('The email address of the owner of the file.'),
  canAddChildren: canAddChildren.describe('Deprecated. Use capabilities.canAddChildren.'),
  readOnly: z.boolean().optional().describe('Whether file content is locked against edits.'),
  readOnlyReason: z.string().optional().describe('Reason for the content lock.'),
  inheritedPermissionsDisabled: z
    .boolean()
    .optional()
    .describe('Whether this folder disables permission inheritance.'),
  downloadRestriction: z
    .object({
      restrictedReader: z
        .boolean()
        .optional()
        .describe('Restrict download, print, and copy for readers and commenters.'),
      restrictedWriter: z.boolean().optional().describe('Extend restrictions to writers.'),
    })
    .optional()
    .describe('Download restrictions set on this item.'),
  resourceUri: z.string().optional().describe('Resource URI for the file.'),
  followUps: z
    .array(
      z.object({
        type: z.enum(['TYPE_UNSPECIFIED', 'ASSIGNMENT', 'SUGGESTION']).optional(),
        commentId: z.string().optional(),
      }),
    )
    .optional()
    .describe('Open follow-ups for the requesting user.'),
  folderProperties: z
    .object({
      syncedComputer: z.boolean().optional(),
      syncFolder: z.boolean().optional(),
    })
    .optional()
    .describe('Special folder synchronization flags.'),
  labels: z
    .array(
      z.object({
        id: z.string().optional(),
        title: z.string().optional(),
        description: z.string().optional(),
        fields: z
          .array(
            z.object({
              id: z.string().optional(),
              title: z.string().optional(),
              selectionValues: z
                .array(z.object({ id: z.string().optional(), title: z.string().optional() }))
                .optional(),
              userEmails: z.array(z.string()).optional(),
              dateValue: z.string().optional(),
              integerValue: z.string().optional(),
              textValue: z.string().optional(),
            }),
          )
          .optional(),
      }),
    )
    .optional()
    .describe('Labels applied to the file.'),
  projectMetadata: z
    .object({
      sources: z
        .array(
          z.object({
            sourceId: z.string().optional(),
            title: z.string().optional(),
            driveSource: z
              .object({ fileId: z.string().optional(), mimeType: z.string().optional() })
              .optional(),
            gmailSource: z.object({ threadId: z.string().optional() }).optional(),
            chatSource: z.looseObject({}).optional().describe('Google Chat space.'),
            calendarSource: z.looseObject({}).optional().describe('Google Calendar event.'),
            urlSource: z.object({ url: z.string().optional() }).optional(),
          }),
        )
        .optional(),
      missionStatement: z.string().optional(),
      emoji: z.string().optional(),
      purpose: z.string().optional(),
    })
    .optional()
    .describe('Project details when requested.'),
  ownerName: z.string().optional().describe('Owner display name in rich metadata.'),
  lastModifyingUserName: z
    .string()
    .optional()
    .describe('Last editor display name in rich metadata.'),
  lastModifyingUserEmail: z.string().optional().describe('Last editor email in rich metadata.'),
  visibility: z
    .enum([
      'VISIBILITY_UNSPECIFIED',
      'PUBLIC',
      'UNLISTED',
      'PUBLIC_TO_DOMAIN',
      'UNLISTED_TO_DOMAIN',
      'PRIVATE',
    ])
    .optional()
    .describe('Sharing visibility in rich metadata.'),
  lastCommentedTime: z
    .string()
    .optional()
    .describe('Most recent comment timestamp in rich metadata.'),
  externalityState: z
    .enum([
      'EXTERNALITY_STATE_UNSPECIFIED',
      'SHARED_EXTERNALLY',
      'OWNED_EXTERNALLY',
      'CREATOR_EXTERNAL',
      'NOT_EXTERNAL',
      'NOT_APPLICABLE',
    ])
    .optional()
    .describe('Sharing or ownership outside the organization.'),
  publishMetadata: z
    .object({
      publishedUrl: z.string().optional(),
      autoPublishEnabled: z.boolean().optional(),
      publishedOutsideDomain: z.boolean().optional(),
      publishedRevisionId: z.string().optional(),
    })
    .optional()
    .describe('Publication details for a published revision.'),
  appProperties: z
    .array(
      z.object({
        name: z.string().describe('Property name within its visibility.'),
        value: z.string().optional().describe('Property value.'),
        isPublic: z.boolean().optional().describe('Whether other apps can access this property.'),
      }),
    )
    .optional()
    .describe('Public properties and private properties visible to this app.'),
  etag: z.string().optional().describe('Opaque file version for conditional updates.'),
  sharedDriveId: z.string().optional().describe('ID of the containing shared drive.'),
  capabilities: z
    .object({
      canAddChildren: canAddChildren,
      canEdit: z.boolean().optional().describe('Whether the requester can edit the file.'),
      canTrash: z.boolean().optional().describe('Whether the requester can trash the file.'),
      canMoveItemWithinDrive: z
        .boolean()
        .optional()
        .describe('Whether the requester can move the item within its drive.'),
    })
    .optional()
    .describe('Actions available to the requester.'),
  shortcutDetails: z
    .object({
      targetFileId: z.string().optional().describe('Shortcut target ID.'),
      targetMimeType: z.string().optional().describe('Target MIME type at shortcut creation.'),
      targetUrl: z.string().optional().describe('Target of a URL shortcut.'),
    })
    .optional()
    .describe('Target details for a shortcut.'),
  starred: z.boolean().optional().describe('Whether the user has starred the file.'),
  trashed: z
    .boolean()
    .optional()
    .describe(
      'Whether the file has been trashed, either explicitly or from a trashed parent folder.',
    ),
  folderColorRgb: z
    .string()
    .optional()
    .describe('The color for a folder or a shortcut to a folder as an RGB hex string.'),
  copyRequiresWriterPermission: z
    .boolean()
    .optional()
    .describe(
      'Whether the options to copy, print, or download this file should be disabled for readers and commenters.',
    ),
  writersCanShare: z
    .boolean()
    .optional()
    .describe(
      "Whether users with only writer permission can modify the file's permissions. Not populated for items in shared drives.",
    ),
});

export type File = z.infer<typeof File>;
