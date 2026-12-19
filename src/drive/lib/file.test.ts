import { describe, expect, it } from 'bun:test';
import { File } from '../entities/File.js';
import { Permission, RestPermission } from '../entities/Permission.js';
import {
  METHOD_FILE_FIELDS,
  PERMISSION_FIELDS,
  projectFile,
  projectPermission,
  projectRestPermission,
  TOOL_FILE_FIELDS,
} from './file.js';

describe('projectFile', () => {
  it('maps the REST resource onto the toolset vocabulary', () => {
    const projected = projectFile({
      id: 'F1',
      name: 'Q2 plan',
      parents: ['P1'],
      mimeType: 'application/vnd.google-apps.document',
      size: '2048',
      description: 'planning doc',
      fileExtension: 'pdf',
      webViewLink: 'https://docs.google.com/document/d/F1/edit',
      sharedWithMeTime: '2026-06-01T00:00:00.000Z',
      createdTime: '2026-05-01T00:00:00.000Z',
      modifiedTime: '2026-06-10T00:00:00.000Z',
      viewedByMeTime: '2026-06-09T00:00:00.000Z',
      owners: [{ emailAddress: 'a@b.example' }],
      capabilities: { canAddChildren: false },
      starred: true,
      trashed: false,
      folderColorRgb: '#ff0000',
      copyRequiresWriterPermission: true,
      writersCanShare: false,
    });
    expect(projected).toEqual({
      id: 'F1',
      title: 'Q2 plan',
      parentId: 'P1',
      mimeType: 'application/vnd.google-apps.document',
      fileSize: '2048',
      description: 'planning doc',
      fileExtension: 'pdf',
      viewUrl: 'https://docs.google.com/document/d/F1/edit',
      sharedWithMeTime: '2026-06-01T00:00:00.000Z',
      createdTime: '2026-05-01T00:00:00.000Z',
      modifiedTime: '2026-06-10T00:00:00.000Z',
      viewedByMeTime: '2026-06-09T00:00:00.000Z',
      owner: 'a@b.example',
      canAddChildren: false,
      capabilities: { canAddChildren: false },
      starred: true,
      trashed: false,
      folderColorRgb: '#ff0000',
      copyRequiresWriterPermission: true,
      writersCanShare: false,
    });
    expect(() => File.parse(projected)).not.toThrow();
  });

  it('cleans nulls and absences to undefined and falls back to the id sentinel', () => {
    const projected = projectFile({ name: null, parents: [] });
    expect(projected.id).toBe('');
    expect(projected.title).toBeUndefined();
    expect(projected.parentId).toBeUndefined();
    expect(projected.owner).toBeUndefined();
    expect(projected.canAddChildren).toBeUndefined();
    expect(projected.contentSnippet).toBeUndefined();
    expect(() => File.parse(projected)).not.toThrow();
  });

  it('maps restrictions, shortcuts, capabilities, and both property namespaces', () => {
    const capabilities = {
      canAddChildren: false,
      canEdit: true,
      canTrash: false,
      canMoveItemWithinDrive: true,
    };
    const result = projectFile({
      id: 'S',
      driveId: 'D',
      shortcutDetails: { targetId: 'T', targetMimeType: 'text/plain' },
      capabilities,
      inheritedPermissionsDisabled: false,
      contentRestrictions: [{ readOnly: true, reason: 'final' }],
      downloadRestrictions: {
        itemDownloadRestriction: { restrictedForReaders: true, restrictedForWriters: false },
      },
      appProperties: { tag: '' },
      properties: { tag: 'visible' },
      owners: [{ displayName: 'Owner' }],
      lastModifyingUser: { displayName: 'Editor', emailAddress: 'e@example.org' },
    });
    expect(File.parse(result)).toEqual({
      id: 'S',
      sharedDriveId: 'D',
      shortcutDetails: { targetFileId: 'T', targetMimeType: 'text/plain' },
      capabilities,
      canAddChildren: false,
      inheritedPermissionsDisabled: false,
      readOnly: true,
      readOnlyReason: 'final',
      downloadRestriction: { restrictedReader: true, restrictedWriter: false },
      appProperties: [
        { name: 'tag', value: '', isPublic: false },
        { name: 'tag', value: 'visible', isPublic: true },
      ],
      ownerName: 'Owner',
      lastModifyingUserName: 'Editor',
      lastModifyingUserEmail: 'e@example.org',
    });
  });

  it('omits unavailable fields without inventing a lock, properties, or an etag', () => {
    const result = projectFile({
      id: 'F',
      capabilities: null,
      shortcutDetails: null,
      contentRestrictions: [],
      driveId: null,
      version: '123',
    });
    expect(JSON.parse(JSON.stringify(File.parse(result)))).toEqual({ id: 'F' });
    expect(projectFile({ properties: {} }).appProperties).toEqual([]);
  });

  it('preserves the optional GA nested shapes and requires property names', () => {
    const file: File = {
      id: 'F',
      etag: 'opaque',
      resourceUri: 'uri',
      followUps: [{ type: 'ASSIGNMENT', commentId: 'C' }],
      labels: [{ fields: [{ integerValue: '42', selectionValues: [{ id: 'A' }] }] }],
      folderProperties: { syncFolder: false },
      shortcutDetails: { targetUrl: 'https://example.org' },
      projectMetadata: { sources: [{ driveSource: { fileId: 'T', mimeType: 'text/plain' } }] },
      visibility: 'PRIVATE',
      lastCommentedTime: '2026-06-01T00:00:00Z',
      externalityState: 'NOT_EXTERNAL',
      publishMetadata: { publishedRevisionId: 'R' },
    };
    expect(File.parse(file)).toEqual(file);
    expect(File.safeParse({ id: 'F', appProperties: [{ value: 'x' }] }).success).toBe(false);
  });

  it('requests the GA fields while preserving the REST method mask', () => {
    const base =
      'id,name,parents,mimeType,size,description,fileExtension,webViewLink,' +
      'sharedWithMeTime,createdTime,modifiedTime,viewedByMeTime,owners(emailAddress),';
    expect(TOOL_FILE_FIELDS).toBe(
      base +
        'capabilities(canAddChildren,canEdit,canTrash,canMoveItemWithinDrive),' +
        'starred,trashed,writersCanShare,inheritedPermissionsDisabled,driveId,' +
        'shortcutDetails(targetId,targetMimeType),appProperties,properties,' +
        'contentRestrictions(readOnly,reason),downloadRestrictions(itemDownloadRestriction)',
    );
    expect(METHOD_FILE_FIELDS).toBe(
      base +
        'capabilities(canAddChildren),starred,trashed,folderColorRgb,copyRequiresWriterPermission,writersCanShare',
    );
  });
});

describe('projectPermission', () => {
  it('projects the documented fields', () => {
    const projected = projectPermission({
      role: 'writer',
      displayName: 'Ada Lovelace',
      type: 'user',
      emailAddress: 'ada@b.example',
      view: 'published',
    });
    expect(projected).toEqual({
      role: 'writer',
      displayName: 'Ada Lovelace',
      type: 'user',
      emailAddress: 'ada@b.example',
      view: 'published',
    });
    expect(() => Permission.parse(projected)).not.toThrow();
  });

  it('drops unknown enum values rather than coercing them', () => {
    const projected = projectPermission({ role: 'somethingNew', type: 'robot', view: 'beta' });
    expect(projected.role).toBeUndefined();
    expect(projected.type).toBeUndefined();
    expect(projected.view).toBeUndefined();
    expect(() => Permission.parse(projected)).not.toThrow();
  });
});

it('requests and projects REST grant details without widening the tool projection', () => {
  const data = {
    id: 'P',
    pendingOwner: false,
    expirationTime: '2027-01-01T00:00:00Z',
    domain: null,
    permissionDetails: [
      { permissionType: 'member', inherited: true, inheritedFrom: 'D', role: 'reader' },
      { permissionType: 'file', inherited: false, role: 'unknown' },
    ],
  };
  expect(PERMISSION_FIELDS).toContain(
    'permissionDetails(permissionType,inherited,inheritedFrom,role)',
  );
  expect(RestPermission.parse(projectRestPermission(data))).toEqual({
    id: 'P',
    pendingOwner: false,
    expirationTime: data.expirationTime,
    permissionDetails: [
      { permissionType: 'member', inherited: true, inheritedFrom: 'D', role: 'reader' },
      { permissionType: 'file', inherited: false },
    ],
  });
  const tool = projectPermission(data);
  expect(Permission.parse(tool)).toEqual({ id: 'P', expirationTime: data.expirationTime });
  expect(tool.pendingOwner).toBeUndefined();
  expect(tool).not.toHaveProperty('permissionDetails');
});
