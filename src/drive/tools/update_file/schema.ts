import { z } from 'zod';
import { File } from '../../entities/File.js';

const AppProperty = z.strictObject({
  name: z.string().describe('Property name within its visibility.'),
  value: z.string().optional().describe('Omit for a name-only tag. Ignored on removal.'),
  isPublic: z
    .boolean()
    .optional()
    .describe('Visible and editable by other apps with access. Defaults to private.'),
});

const DownloadRestriction = z.strictObject({
  restrictedReader: z
    .boolean()
    .optional()
    .describe('Restrict downloading, printing, and copying for viewers and commenters.'),
  restrictedWriter: z
    .boolean()
    .optional()
    .describe('Restrict these actions for editors, which also restricts readers.'),
});

const restrictions = {
  inheritedPermissionsDisabled: z
    .boolean()
    .optional()
    .describe('Disable inherited permissions on a folder.'),
  readOnly: z
    .boolean()
    .optional()
    .describe('Lock file content against edits or unlock it with false.'),
  readOnlyReason: z
    .string()
    .optional()
    .describe('Reason for the lock. Requires readOnly to be true.'),
  downloadRestriction: DownloadRestriction.optional().describe(
    'File restrictions set by the owner or shared drive organizer.',
  ),
};

export const schema = {
  input: z
    .strictObject({
      fileId: z.string().min(1).describe('ID of the file to update.'),
      upsertAppProperties: z
        .array(AppProperty)
        .optional()
        .describe('Add or replace properties. Avoid secrets and personal data.'),
      removeAppProperties: z
        .array(AppProperty)
        .optional()
        .describe('Remove properties by name and visibility. Missing properties are ignored.'),
      title: z.string().min(1).optional().describe('New file title.'),
      parentId: z
        .string()
        .min(1)
        .optional()
        .describe('Destination folder ID replacing the current parent.'),
      description: z.string().optional().describe('New description. An empty string clears it.'),
      folderColorRgb: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional()
        .describe('Folder color in #RRGGBB, snapped to the nearest Drive palette color.'),
      starred: File.shape.starred,
      writersCanShare: File.shape.writersCanShare,
      ...restrictions,
      etag: z
        .string()
        .min(1)
        .optional()
        .describe(
          'Pass the exact File.etag or Revision.fileEtag previously received to reject stale writes. Otherwise omit.',
        ),
    })
    .refine((args) => args.readOnlyReason === undefined || args.readOnly === true, {
      path: ['readOnlyReason'],
      message: 'A reason requires readOnly to be true.',
    }),
  output: File.omit({ folderColorRgb: true, copyRequiresWriterPermission: true }).extend({
    ...restrictions,
    // Optional GA metadata outside the REST files.update response projection.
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
              driveSource: z.object({ fileId: z.string().optional() }).optional(),
              gmailSource: z.object({ threadId: z.string().optional() }).optional(),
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
      .array(AppProperty)
      .optional()
      .describe('Public properties and private properties visible to this app.'),
    etag: z.string().optional().describe('Opaque file version for conditional updates.'),
    sharedDriveId: z.string().optional().describe('ID of the containing shared drive.'),
    capabilities: z
      .object({
        canAddChildren: File.shape.canAddChildren,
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
  }),
};
