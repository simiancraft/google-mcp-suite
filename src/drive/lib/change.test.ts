import { describe, expect, it } from 'bun:test';
import { Change } from '../entities/Change.js';
import { CHANGE_FIELDS, projectChange } from './change.js';
import { METHOD_FILE_FIELDS } from './file.js';
import { SHARED_DRIVE_FIELDS } from './shared-drive.js';

describe('projectChange', () => {
  it('projects a file change with the updated file state', () => {
    const projected = projectChange({
      kind: 'drive#change',
      changeType: 'file',
      removed: false,
      fileId: 'F1',
      time: '2026-12-19T00:00:00.000Z',
      file: { id: 'F1', name: 'notes.txt', parents: ['P1'], trashed: true },
    });
    expect(JSON.parse(JSON.stringify(projected))).toEqual({
      removed: false,
      file: { id: 'F1', title: 'notes.txt', parentId: 'P1', trashed: true },
      fileId: 'F1',
      time: '2026-12-19T00:00:00.000Z',
      changeType: 'file',
    });
    expect(() => Change.parse(projected)).not.toThrow();
  });

  it('projects a shared drive change with the updated drive state', () => {
    const projected = projectChange({
      changeType: 'drive',
      removed: false,
      driveId: 'D1',
      time: '2026-12-19T00:00:00.000Z',
      drive: { id: 'D1', name: 'Marketing' },
    });
    expect(JSON.parse(JSON.stringify(projected))).toEqual({
      removed: false,
      time: '2026-12-19T00:00:00.000Z',
      driveId: 'D1',
      changeType: 'drive',
      drive: { id: 'D1', name: 'Marketing' },
    });
    expect(() => Change.parse(projected)).not.toThrow();
  });

  it('projects a removal as an entry with no file or drive state', () => {
    const projected = projectChange({
      changeType: 'file',
      removed: true,
      fileId: 'F2',
      time: '2026-12-19T00:00:00.000Z',
      file: null as never,
      drive: null as never,
    });
    expect(JSON.parse(JSON.stringify(projected))).toEqual({
      removed: true,
      fileId: 'F2',
      time: '2026-12-19T00:00:00.000Z',
      changeType: 'file',
    });
    expect(() => Change.parse(projected)).not.toThrow();
  });

  it('drops an unknown changeType and cleans nulls to absent fields', () => {
    const projected = projectChange({
      changeType: 'teamDrive',
      removed: null,
      fileId: null,
      time: null,
      driveId: null,
    });
    expect(JSON.parse(JSON.stringify(projected))).toEqual({});
    expect(JSON.parse(JSON.stringify(projectChange({})))).toEqual({});
    expect(() => Change.parse(projected)).not.toThrow();
  });
});

describe('CHANGE_FIELDS', () => {
  it('requests exactly what the projection consumes', () => {
    expect(CHANGE_FIELDS).toBe(
      `removed,fileId,time,driveId,changeType,file(${METHOD_FILE_FIELDS}),drive(${SHARED_DRIVE_FIELDS})`,
    );
  });
});
