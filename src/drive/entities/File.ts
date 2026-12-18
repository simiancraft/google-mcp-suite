import { z } from 'zod';

const canAddChildren = z
  .boolean()
  .optional()
  .describe(
    'Output only. Whether the requester can add children to this folder. This is always false for non-folder types.',
  );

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
  canAddChildren: canAddChildren.describe('Deprecated: use capabilities.canAddChildren.'),
  readOnly: z
    .boolean()
    .optional()
    .describe('Whether the content of the file is read-only (locked).'),
  readOnlyReason: z
    .string()
    .optional()
    .describe('The reason why the file was put into a read-only (locked) state.'),
  inheritedPermissionsDisabled: z
    .boolean()
    .optional()
    .describe(
      'Whether inherited permissions are disabled on this folder. This is always false for non-folder types.',
    ),
  downloadRestriction: z
    .object({
      restrictedReader: z
        .boolean()
        .optional()
        .describe(
          'Optional. Whether download, print, and copy are restricted for readers (viewers) and commenters.',
        ),
      restrictedWriter: z
        .boolean()
        .optional()
        .describe(
          'Optional. Whether download, print, and copy are restricted for writers (editors). If true, download, print, and copy are also restricted for readers and commenters.',
        ),
    })
    .optional()
    .describe('Optional. Restrictions applied to downloading, printing, and copying the file.'),
  resourceUri: z.string().optional().describe('The resource URI of the file.'),
  followUps: z
    .array(
      z.object({
        type: z
          .enum(['TYPE_UNSPECIFIED', 'ASSIGNMENT', 'SUGGESTION'])
          .optional()
          .describe('Output only. The kind of follow-up.'),
        commentId: z
          .string()
          .optional()
          .describe(
            'Output only. The id of the comment thread that needs attention. Matches CommentThread.commentId.',
          ),
      }),
    )
    .optional()
    .describe(
      'Output only. Open follow-ups on this file for the requesting user. Empty when the user has nothing to act on.',
    ),
  folderProperties: z
    .object({
      syncedComputer: z
        .boolean()
        .optional()
        .describe(
          'Whether the folder is the root folder representing a synced computer or device.',
        ),
      syncFolder: z
        .boolean()
        .optional()
        .describe('Whether the folder is a synced folder from a computer or device.'),
    })
    .optional()
    .describe('Populated only for folders with special properties.'),
  labels: z
    .array(
      z.object({
        id: z.string().optional().describe('The ID of the label.'),
        title: z.string().optional().describe('The display title of the label.'),
        description: z.string().optional().describe('The description of the label.'),
        fields: z
          .array(
            z.object({
              id: z.string().optional().describe('The ID of the field.'),
              title: z.string().optional().describe('The display title of the field.'),
              selectionValues: z
                .array(
                  z.object({
                    id: z.string().optional().describe('The ID of the choice.'),
                    title: z.string().optional().describe('The display title of the choice.'),
                  }),
                )
                .optional()
                .describe('Selected choices of a selection field.'),
              userEmails: z
                .array(z.string())
                .optional()
                .describe('Email addresses of the users set on a user field.'),
              dateValue: z
                .string()
                .optional()
                .describe('The value of a date field, formatted as YYYY-MM-DD.'),
              integerValue: z.string().optional().describe('The value of an integer field.'),
              textValue: z.string().optional().describe('The value of a text field.'),
            }),
          )
          .optional()
          .describe('The fields of the label that have a value on the file.'),
      }),
    )
    .optional()
    .describe('Output only. Labels applied to the file.'),
  projectMetadata: z
    .object({
      sources: z
        .array(
          z.object({
            sourceId: z
              .string()
              .optional()
              .describe('Server-assigned identifier of the source within the project.'),
            title: z
              .string()
              .optional()
              .describe('Human-readable title of the source, if applicable.'),
            driveSource: z
              .object({
                fileId: z.string().optional().describe('Output only. The Drive item ID.'),
                mimeType: z
                  .string()
                  .optional()
                  .describe('Output only. The MIME type of the Drive item, if known.'),
              })
              .optional()
              .describe('Output only. A Drive file or folder.'),
            gmailSource: z
              .object({
                threadId: z
                  .string()
                  .optional()
                  .describe(
                    "Output only. The thread ID in Gmail's server permanent ID format (for example, thread-f:1570099985108600423), which Gmail tools accept as is.",
                  ),
              })
              .optional()
              .describe('Output only. A Gmail thread.'),
            chatSource: z.looseObject({}).optional().describe('Output only. A Google Chat space.'),
            calendarSource: z
              .looseObject({})
              .optional()
              .describe('Output only. A Google Calendar event.'),
            urlSource: z
              .object({
                url: z.string().optional().describe('Output only. The URL of the web page.'),
              })
              .optional()
              .describe('Output only. A web page.'),
          }),
        )
        .optional()
        .describe('Sources attached to the project.'),
      missionStatement: z.string().optional().describe('Deprecated: use purpose.'),
      emoji: z.string().optional().describe('The project emoji.'),
      purpose: z.string().optional().describe('The project purpose.'),
    })
    .optional()
    .describe(
      'Output only. Populated only for Drive Projects (mimeType = "application/vnd.google-apps.project") when project details are requested. Top-level File fields describe the project item itself.',
    ),
  ownerName: z
    .string()
    .optional()
    .describe(
      'Output only. Display name of the owner of the file. See owner for the email address. Only populated when includeRichMetadata is true on GetFile or SearchFiles.',
    ),
  lastModifyingUserName: z
    .string()
    .optional()
    .describe(
      'Output only. Display name of the user who last modified the file. Only populated when includeRichMetadata is true on GetFile or SearchFiles.',
    ),
  lastModifyingUserEmail: z
    .string()
    .optional()
    .describe(
      'Output only. Email address of the user who last modified the file. Only populated when includeRichMetadata is true on GetFile or SearchFiles.',
    ),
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
    .describe(
      'Output only. Sharing visibility state of the file. Only populated when includeRichMetadata is true on GetFile or SearchFiles.',
    ),
  lastCommentedTime: z
    .string()
    .optional()
    .describe(
      'Output only. The time at which the file was last commented on. Only populated when includeRichMetadata is true on GetFile or SearchFiles.',
    ),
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
    .describe(
      "Output only. Whether the file is shared with, owned by, or created by users outside of the requester's organization. See ExternalityState for precedence when more than one applies. Only populated when includeExternalityState is true on GetFile, ListFiles, or SearchFiles.",
    ),
  publishMetadata: z
    .object({
      publishedUrl: z
        .string()
        .optional()
        .describe(
          'Output only. The web URL to the published revision. Only present when the entire document is published to the web.',
        ),
      autoPublishEnabled: z
        .boolean()
        .optional()
        .describe('Output only. Whether subsequent revisions will be automatically republished.'),
      publishedOutsideDomain: z
        .boolean()
        .optional()
        .describe('Output only. Whether the file or revision is published outside the domain.'),
      publishedRevisionId: z
        .string()
        .optional()
        .describe('Output only. The ID of the published revision.'),
    })
    .optional()
    .describe(
      "Output only. Publishing metadata for the file. Only populated when includeRichMetadata is true on GetFile, the file has a published revision, and the caller has permission to read the file's revisions.",
    ),
  appProperties: z
    .array(
      z.object({
        name: z.string().describe('Required. The name of the property.'),
        value: z.string().optional().describe('Optional. The value of the property.'),
        isPublic: z
          .boolean()
          .optional()
          .describe(
            'Optional. Whether the property is public. Public properties are visible to, and editable by, any app with access to the file. Private properties are only visible to, and editable by, the app that created them. When isPublic is omitted, the property is private. A public and a private property may share the same name.',
          ),
      }),
    )
    .optional()
    .describe(
      "Output only. Custom name/value properties attached to the file by apps: the public properties, plus the calling app's private properties. Empty when the file has no such properties.",
    ),
  etag: z
    .string()
    .optional()
    .describe(
      'Output only. An opaque version identifier for the file that changes whenever the file is modified.',
    ),
  sharedDriveId: z
    .string()
    .optional()
    .describe(
      'The ID of the shared drive the file resides in. Only populated for items in shared drives.',
    ),
  capabilities: z
    .object({
      canAddChildren: canAddChildren,
      canEdit: z
        .boolean()
        .optional()
        .describe('Output only. Whether the requester can edit this file.'),
      canTrash: z
        .boolean()
        .optional()
        .describe('Output only. Whether the requester can move this file to the trash.'),
      canMoveItemWithinDrive: z
        .boolean()
        .optional()
        .describe(
          'Output only. Whether the requester can move this item within its drive (My Drive or shared drive).',
        ),
    })
    .optional()
    .describe('Output only. Capabilities of the file for the requester.'),
  shortcutDetails: z
    .object({
      targetFileId: z
        .string()
        .optional()
        .describe(
          'The ID of the file or folder that this shortcut points to. The target may no longer exist or be accessible to the requester.',
        ),
      targetMimeType: z
        .string()
        .optional()
        .describe(
          "The MIME type of the shortcut's target as recorded when the shortcut was created. It is not refreshed if the target later changes, and the target may no longer exist or be accessible to the requester.",
        ),
      targetUrl: z
        .string()
        .optional()
        .describe(
          'The URL that this shortcut points to, if it points to a URL instead of to a file or folder.',
        ),
    })
    .optional()
    .describe(
      'Populated only for shortcut files (mimeType = "application/vnd.google-apps.shortcut"). Top-level File fields describe the shortcut item itself.',
    ),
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
