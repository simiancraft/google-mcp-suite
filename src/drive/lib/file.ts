import type { drive_v3 } from '@googleapis/drive';
import { narrow } from '../../lib/utils/narrow.js';
import type { File } from '../entities/File.js';
import { Permission, type RestPermission } from '../entities/Permission.js';

const baseFields =
  'id,name,parents,mimeType,size,description,fileExtension,webViewLink,' +
  'sharedWithMeTime,createdTime,modifiedTime,viewedByMeTime,owners(emailAddress),';

export const TOOL_FILE_FIELDS =
  baseFields +
  'capabilities(canAddChildren,canEdit,canTrash,canMoveItemWithinDrive),' +
  'starred,trashed,writersCanShare,inheritedPermissionsDisabled,driveId,' +
  'shortcutDetails(targetId,targetMimeType),appProperties,properties,' +
  'contentRestrictions(readOnly,reason),downloadRestrictions(itemDownloadRestriction)';

/** Preserve the methods' selection, including both REST-only write flags. */
export const METHOD_FILE_FIELDS =
  baseFields +
  'capabilities(canAddChildren),starred,trashed,folderColorRgb,copyRequiresWriterPermission,writersCanShare';

/**
 * Project a REST file resource onto the File shape: `name` → `title`,
 * `parents[0]` → `parentId`, `owners[0].emailAddress` → `owner`,
 * `webViewLink` → `viewUrl`, `size` → `fileSize`,
 * `capabilities.canAddChildren` → `canAddChildren`; nulls clean to undefined.
 * `contentSnippet` is never populated: the REST API serves no snippet.
 */
export function projectFile(data: drive_v3.Schema$File): File {
  const capabilities = data.capabilities ?? undefined;
  const shortcut = data.shortcutDetails ?? undefined;
  const lock = data.contentRestrictions?.[0];
  const restriction = data.downloadRestrictions?.itemDownloadRestriction;
  return {
    id: data.id ?? '',
    title: data.name ?? undefined,
    parentId: data.parents?.[0] ?? undefined,
    mimeType: data.mimeType ?? undefined,
    fileSize: data.size ?? undefined,
    description: data.description ?? undefined,
    fileExtension: data.fileExtension ?? undefined,
    viewUrl: data.webViewLink ?? undefined,
    sharedWithMeTime: data.sharedWithMeTime ?? undefined,
    createdTime: data.createdTime ?? undefined,
    modifiedTime: data.modifiedTime ?? undefined,
    viewedByMeTime: data.viewedByMeTime ?? undefined,
    owner: data.owners?.[0]?.emailAddress ?? undefined,
    canAddChildren: data.capabilities?.canAddChildren ?? undefined,
    capabilities: capabilities && {
      canAddChildren: capabilities.canAddChildren ?? undefined,
      canEdit: capabilities.canEdit ?? undefined,
      canTrash: capabilities.canTrash ?? undefined,
      canMoveItemWithinDrive: capabilities.canMoveItemWithinDrive ?? undefined,
    },
    sharedDriveId: data.driveId ?? undefined,
    shortcutDetails: shortcut && {
      targetFileId: shortcut.targetId ?? undefined,
      targetMimeType: shortcut.targetMimeType ?? undefined,
    },
    inheritedPermissionsDisabled: data.inheritedPermissionsDisabled ?? undefined,
    readOnly: lock?.readOnly ?? undefined,
    readOnlyReason: lock?.reason ?? undefined,
    downloadRestriction: restriction && {
      restrictedReader: restriction.restrictedForReaders ?? undefined,
      restrictedWriter: restriction.restrictedForWriters ?? undefined,
    },
    appProperties:
      data.appProperties || data.properties
        ? [
            ...Object.entries(data.appProperties ?? {}).map(([name, value]) => ({
              name,
              value,
              isPublic: false,
            })),
            ...Object.entries(data.properties ?? {}).map(([name, value]) => ({
              name,
              value,
              isPublic: true,
            })),
          ]
        : undefined,
    ownerName: data.owners?.[0]?.displayName ?? undefined,
    lastModifyingUserName: data.lastModifyingUser?.displayName ?? undefined,
    lastModifyingUserEmail: data.lastModifyingUser?.emailAddress ?? undefined,
    starred: data.starred ?? undefined,
    trashed: data.trashed ?? undefined,
    folderColorRgb: data.folderColorRgb ?? undefined,
    copyRequiresWriterPermission: data.copyRequiresWriterPermission ?? undefined,
    writersCanShare: data.writersCanShare ?? undefined,
  };
}

/** Project a REST permission onto the Permission shape; unknown enum values drop rather than masquerade. */
export function projectPermission(data: drive_v3.Schema$Permission): Permission {
  return {
    role: narrow(data.role, Permission.shape.role.unwrap().options),
    displayName: data.displayName ?? undefined,
    type: narrow(data.type, Permission.shape.type.unwrap().options),
    emailAddress: data.emailAddress ?? undefined,
    id: data.id ?? undefined,
    expirationTime: data.expirationTime ?? undefined,
    pendingOwner: data.pendingOwner === true ? true : undefined,
    view: narrow(data.view, Permission.shape.view.unwrap().options),
  };
}

export const PERMISSION_FIELDS =
  'id,role,displayName,type,emailAddress,view,domain,allowFileDiscovery,pendingOwner,' +
  'expirationTime,deleted,inheritedPermissionsDisabled,permissionDetails(permissionType,inherited,inheritedFrom,role)';

export function projectRestPermission(data: drive_v3.Schema$Permission): RestPermission {
  return {
    ...projectPermission(data),
    domain: data.domain ?? undefined,
    allowFileDiscovery: data.allowFileDiscovery ?? undefined,
    pendingOwner: data.pendingOwner ?? undefined,
    deleted: data.deleted ?? undefined,
    inheritedPermissionsDisabled: data.inheritedPermissionsDisabled ?? undefined,
    permissionDetails: data.permissionDetails?.map((detail) => ({
      permissionType: detail.permissionType ?? undefined,
      inherited: detail.inherited ?? undefined,
      inheritedFrom: detail.inheritedFrom ?? undefined,
      role: narrow(detail.role, Permission.shape.role.unwrap().options),
    })),
  };
}
