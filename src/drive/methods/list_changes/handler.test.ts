import { describe, expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { CHANGE_FIELDS } from '../../lib/change.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params?: drive_v3.Params$Resource$Changes$List };

const FIELDS = `nextPageToken,newStartPageToken,changes(${CHANGE_FIELDS})`;

function fakeDrive(captured: Captured, data: object): drive_v3.Drive {
  return {
    changes: {
      list: async (params: drive_v3.Params$Resource$Changes$List) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as drive_v3.Drive;
}

describe('list_changes', () => {
  it('reads a continuation page with exact parameters and no new checkpoint', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeDrive(captured, {
        kind: 'drive#changeList',
        changes: [
          {
            kind: 'drive#change',
            changeType: 'file',
            removed: false,
            fileId: 'F1',
            time: '2026-12-19T00:00:00.000Z',
            file: { id: 'F1', name: 'notes.txt', mimeType: 'text/plain' },
          },
        ],
        nextPageToken: 'PAGE2',
      }),
      schema.input.parse({
        pageToken: 'START',
        driveId: 'D1',
        includeCorpusRemovals: true,
        includeRemoved: false,
        pageSize: 50,
        restrictToMyDrive: false,
      }),
    );
    expect(captured.params).toEqual({
      pageToken: 'START',
      driveId: 'D1',
      includeCorpusRemovals: true,
      includeRemoved: false,
      pageSize: 50,
      restrictToMyDrive: false,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      fields: FIELDS,
    });
    expect(JSON.parse(JSON.stringify(result))).toEqual({
      changes: [
        {
          removed: false,
          file: { id: 'F1', title: 'notes.txt', mimeType: 'text/plain' },
          fileId: 'F1',
          time: '2026-12-19T00:00:00.000Z',
          changeType: 'file',
        },
      ],
      nextPageToken: 'PAGE2',
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('reads the terminal page, removals included, with the new checkpoint', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeDrive(captured, {
        changes: [
          { changeType: 'file', removed: true, fileId: 'F2', time: '2026-12-19T00:01:00.000Z' },
          {
            changeType: 'drive',
            removed: false,
            driveId: 'D1',
            time: '2026-12-19T00:02:00.000Z',
            drive: { id: 'D1', name: 'Marketing' },
          },
        ],
        newStartPageToken: 'CHECKPOINT',
      }),
      schema.input.parse({ pageToken: 'PAGE2' }),
    );
    expect(captured.params).toEqual({
      pageToken: 'PAGE2',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      fields: FIELDS,
    });
    expect(JSON.parse(JSON.stringify(result))).toEqual({
      changes: [
        { removed: true, fileId: 'F2', time: '2026-12-19T00:01:00.000Z', changeType: 'file' },
        {
          removed: false,
          time: '2026-12-19T00:02:00.000Z',
          driveId: 'D1',
          changeType: 'drive',
          drive: { id: 'D1', name: 'Marketing' },
        },
      ],
      newStartPageToken: 'CHECKPOINT',
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('serves a quiet feed as an empty list with the checkpoint', async () => {
    for (const data of [
      { newStartPageToken: 'SAME' },
      { changes: null, nextPageToken: null, newStartPageToken: 'SAME' },
    ]) {
      const result = await handler(fakeDrive({}, data), { pageToken: 'SAME' });
      expect(JSON.parse(JSON.stringify(result))).toEqual({
        changes: [],
        newStartPageToken: 'SAME',
      });
      expect(() => schema.output.parse(result)).not.toThrow();
    }
  });

  it('requires the caller-held pageToken and rejects unknown keys', () => {
    expect(() => schema.input.parse({})).toThrow();
    expect(() => schema.input.parse({ pageToken: 'P', spaces: 'drive' })).toThrow();
    expect(() => schema.input.parse({ pageToken: 'P', pageSize: 1.5 })).toThrow();
  });
});
