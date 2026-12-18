import { describe, expect, it, mock } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { z } from 'zod';
import { methods } from '../../methods/registry.js';
import { service } from '../../service.js';
import { update_file } from './index.js';

const { schema, handler } = update_file;
const base = {
  fileId: 'F',
  supportsAllDrives: true,
  fields:
    'id,name,parents,mimeType,size,description,fileExtension,webViewLink,' +
    'sharedWithMeTime,createdTime,modifiedTime,viewedByMeTime,owners(emailAddress),' +
    'capabilities(canAddChildren,canEdit,canTrash,canMoveItemWithinDrive),' +
    'starred,trashed,writersCanShare,inheritedPermissionsDisabled,driveId,shortcutDetails(targetId,targetMimeType),' +
    'appProperties,properties,contentRestrictions(readOnly,reason),downloadRestrictions(itemDownloadRestriction)',
};

function stub(data: drive_v3.Schema$File, parents: string[] = []) {
  const get = mock(async (..._args: unknown[]) => ({ data: { parents } }));
  const update = mock(async (..._args: unknown[]) => ({ data, headers: { etag: '"next"' } }));
  return { get, update, drive: { files: { get, update } } as unknown as drive_v3.Drive };
}

describe('staged GA update_file', () => {
  it('keeps the REST method public and pins the replacement contract', () => {
    expect(service.operations['update_file']).toBe(methods.update_file);
    const legacy = {
      fileId: 'F',
      name: 'plan',
      addParents: 'P',
      removeParents: 'Q',
      copyRequiresWriterPermission: true,
    };
    expect(methods.update_file.schema.input.parse(legacy)).toEqual(legacy);
    expect(schema.input.safeParse(legacy).success).toBe(false);
    expect(update_file.source).toBe(
      'https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/update_file',
    );
    expect(update_file.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    });
    expect(z.toJSONSchema(schema.input).required).toEqual(['fileId']);
  });

  it('rejects invalid patch values', () => {
    for (const patch of [
      { title: '' },
      { parentId: '' },
      { folderColorRgb: 'blue' },
      { readOnlyReason: 'why', readOnly: false },
      { upsertAppProperties: [{ value: 'x' }] },
    ]) {
      expect(schema.input.safeParse({ fileId: 'F', ...patch }).success).toBe(false);
    }
  });

  it('moves and renames a folder with a conditional patch', async () => {
    const { drive, get, update } = stub(
      {
        id: 'F',
        name: 'Plan',
        parents: ['P'],
        inheritedPermissionsDisabled: false,
        driveId: 'D',
        capabilities: { canAddChildren: true },
      },
      ['Q'],
    );
    const result = await handler(
      drive,
      schema.input.parse({
        fileId: 'F',
        parentId: 'P',
        title: 'Plan',
        description: '',
        folderColorRgb: '#00ffAA',
        inheritedPermissionsDisabled: false,
        starred: false,
        etag: '"old"',
      }),
    );
    expect(get.mock.calls).toEqual([[{ fileId: 'F', fields: 'parents', supportsAllDrives: true }]]);
    expect(update.mock.calls).toEqual([
      [
        {
          ...base,
          addParents: 'P',
          removeParents: 'Q',
          requestBody: {
            name: 'Plan',
            description: '',
            folderColorRgb: '#00ffAA',
            inheritedPermissionsDisabled: false,
            starred: false,
          },
        },
        { headers: { 'If-Match': '"old"' } },
      ],
    ]);
    expect(schema.output.parse(result)).toEqual({
      id: 'F',
      title: 'Plan',
      parentId: 'P',
      inheritedPermissionsDisabled: false,
      sharedDriveId: 'D',
      canAddChildren: true,
      capabilities: { canAddChildren: true },
      appProperties: [],
      etag: '"next"',
    });
  });

  it('keeps public and private keys distinct, removes with null, and sets restrictions', async () => {
    const restrictions = {
      contentRestrictions: [{ readOnly: true, reason: 'final' }],
      downloadRestrictions: {
        itemDownloadRestriction: { restrictedForReaders: true, restrictedForWriters: false },
      },
    };
    const { drive, get, update } = stub({
      id: 'F',
      ...restrictions,
      appProperties: { tag: '' },
      properties: { tag: 'x' },
    });
    const downloadRestriction = { restrictedReader: true, restrictedWriter: false };
    const result = await handler(
      drive,
      schema.input.parse({
        fileId: 'F',
        writersCanShare: false,
        readOnly: true,
        readOnlyReason: 'final',
        downloadRestriction,
        upsertAppProperties: [{ name: 'tag' }, { name: 'tag', isPublic: true, value: 'x' }],
        removeAppProperties: [
          { name: 'old', value: 'ignored' },
          { name: 'shared', isPublic: true },
        ],
      }),
    );
    expect(get).not.toHaveBeenCalled();
    expect(update.mock.calls).toEqual([
      [
        {
          ...base,
          requestBody: {
            writersCanShare: false,
            ...restrictions,
            appProperties: { tag: '', old: null },
            properties: { tag: 'x', shared: null },
          },
        },
      ],
    ]);
    expect(schema.output.parse(result)).toEqual({
      id: 'F',
      etag: '"next"',
      readOnly: true,
      readOnlyReason: 'final',
      downloadRestriction,
      appProperties: [
        { name: 'tag', value: '', isPublic: false },
        { name: 'tag', value: 'x', isPublic: true },
      ],
    });
  });

  it('adds a parent to an orphaned shortcut and projects its target', async () => {
    const { drive, update } = stub({
      id: 'F',
      parents: ['P'],
      shortcutDetails: { targetId: 'T', targetMimeType: 'text/plain' },
    });
    const result = await handler(drive, { fileId: 'F', parentId: 'P' });
    expect(update.mock.calls).toEqual([[{ ...base, addParents: 'P', requestBody: {} }]]);
    expect(schema.output.parse(result).shortcutDetails).toEqual({
      targetFileId: 'T',
      targetMimeType: 'text/plain',
    });
  });

  it('unlocks without removing an unchanged parent', async () => {
    const { drive, update } = stub({ id: 'F', contentRestrictions: [{ readOnly: false }] }, ['P']);
    const result = await handler(drive, { fileId: 'F', parentId: 'P', readOnly: false });
    expect(update.mock.calls).toEqual([
      [{ ...base, requestBody: { contentRestrictions: [{ readOnly: false }] } }],
    ]);
    expect(schema.output.parse(result).readOnly).toBe(false);
  });

  it('propagates a stale precondition without retrying unconditionally', async () => {
    const { drive, update } = stub({});
    const stale = Object.assign(new Error('Precondition Failed'), { code: 412 });
    update.mockRejectedValueOnce(stale);
    await expect(handler(drive, { fileId: 'F', title: 'Plan', etag: '"stale"' })).rejects.toBe(
      stale,
    );
    expect(update.mock.calls).toEqual([
      [{ ...base, requestBody: { name: 'Plan' } }, { headers: { 'If-Match': '"stale"' } }],
    ]);
  });
});
