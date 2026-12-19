import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { projectFile } from '../../lib/file.js';
import { schema } from './schema.js';

type Input = z.infer<typeof schema.input>;

const fields =
  'id,name,parents,mimeType,size,description,fileExtension,webViewLink,' +
  'sharedWithMeTime,createdTime,modifiedTime,viewedByMeTime,owners(emailAddress),' +
  'capabilities(canAddChildren,canEdit,canTrash,canMoveItemWithinDrive)' +
  ',starred,trashed,writersCanShare,inheritedPermissionsDisabled,driveId,shortcutDetails(targetId,targetMimeType),' +
  'appProperties,properties,contentRestrictions(readOnly,reason),downloadRestrictions(itemDownloadRestriction)';

function propertyPatch(args: Input, isPublic: boolean) {
  const entries = new Map<string, string | null>();
  for (const property of args.upsertAppProperties ?? []) {
    if ((property.isPublic ?? false) === isPublic) entries.set(property.name, property.value ?? '');
  }
  for (const property of args.removeAppProperties ?? []) {
    if ((property.isPublic ?? false) === isPublic) entries.set(property.name, null);
  }
  // Drive clears entries with null, which the generated string index signature omits.
  return entries.size ? (Object.fromEntries(entries) as Record<string, string>) : undefined;
}

export async function handler(
  drive: drive_v3.Drive,
  args: Input,
): Promise<z.infer<typeof schema.output>> {
  const { fileId, parentId, downloadRestriction, readOnly, etag } = args;
  let addParents: string | undefined;
  let removeParents: string | undefined;
  if (parentId !== undefined) {
    const { data } = await drive.files.get({ fileId, fields: 'parents', supportsAllDrives: true });
    const parents = data.parents ?? [];
    if (!parents.includes(parentId)) addParents = parentId;
    removeParents = parents.filter((id) => id !== parentId).join(',') || undefined;
  }

  const params = forGoogle({
    fileId,
    addParents,
    removeParents,
    fields,
    supportsAllDrives: true,
    requestBody: forGoogle({
      name: args.title,
      description: args.description,
      starred: args.starred,
      writersCanShare: args.writersCanShare,
      folderColorRgb: args.folderColorRgb,
      inheritedPermissionsDisabled: args.inheritedPermissionsDisabled,
      appProperties: propertyPatch(args, false),
      properties: propertyPatch(args, true),
      contentRestrictions:
        readOnly === undefined ? undefined : [forGoogle({ readOnly, reason: args.readOnlyReason })],
      downloadRestrictions: downloadRestriction && {
        itemDownloadRestriction: forGoogle({
          restrictedForReaders: downloadRestriction.restrictedReader,
          restrictedForWriters: downloadRestriction.restrictedWriter,
        }),
      },
    }),
  });
  const { data, headers } =
    etag === undefined
      ? await drive.files.update(params)
      : await drive.files.update(params, { headers: { 'If-Match': etag } });
  const lock = data.contentRestrictions?.[0];
  const restriction = data.downloadRestrictions?.itemDownloadRestriction;
  const capabilities = data.capabilities;
  const shortcut = data.shortcutDetails;
  return schema.output.parse({
    ...projectFile(data),
    sharedDriveId: data.driveId ?? undefined,
    shortcutDetails: shortcut && {
      targetFileId: shortcut.targetId,
      targetMimeType: shortcut.targetMimeType,
    },
    capabilities: capabilities && {
      canAddChildren: capabilities.canAddChildren,
      canEdit: capabilities.canEdit,
      canTrash: capabilities.canTrash,
      canMoveItemWithinDrive: capabilities.canMoveItemWithinDrive,
    },
    appProperties: [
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
    ],
    readOnly: lock?.readOnly ?? undefined,
    readOnlyReason: lock?.reason ?? undefined,
    inheritedPermissionsDisabled: data.inheritedPermissionsDisabled ?? undefined,
    downloadRestriction: restriction && {
      restrictedReader: restriction.restrictedForReaders ?? undefined,
      restrictedWriter: restriction.restrictedForWriters ?? undefined,
    },
    etag: headers?.['etag'],
  });
}
