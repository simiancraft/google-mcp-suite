import { describe, expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { METHOD_FILE_FIELDS } from '../../lib/file.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params?: drive_v3.Params$Resource$Files$Copy };

function fakeDrive(captured: Captured, data: drive_v3.Schema$File): drive_v3.Drive {
  return {
    files: {
      copy: async (params: drive_v3.Params$Resource$Files$Copy) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as drive_v3.Drive;
}

describe('copy_file_with_comments', () => {
  it('requests open comments and sets the destination name and parent', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeDrive(captured, { id: 'F2', name: 'Plan', parents: ['P9'], starred: false }),
      schema.input.parse({ fileId: 'F1', name: 'Plan', parents: ['P9'] }),
    );
    expect(captured.params).toStrictEqual({
      fileId: 'F1',
      copyComments: true,
      requestBody: { name: 'Plan', parents: ['P9'] },
      fields: METHOD_FILE_FIELDS,
      supportsAllDrives: true,
    });
    expect(schema.output.parse(result)).toEqual({
      id: 'F2',
      title: 'Plan',
      parentId: 'P9',
      starred: false,
    });
  });

  it('still requests open comments when Drive chooses the name and parent', async () => {
    const captured: Captured = {};
    const result = await handler(fakeDrive(captured, { id: 'F3' }), { fileId: 'F1' });
    expect(captured.params).toStrictEqual({
      fileId: 'F1',
      copyComments: true,
      requestBody: {},
      fields: METHOD_FILE_FIELDS,
      supportsAllDrives: true,
    });
    expect(schema.output.parse(result)).toEqual({ id: 'F3' });
  });

  it('rejects a flag override or multiple parent folders', () => {
    expect(() => schema.input.parse({ fileId: 'F1', copyComments: false })).toThrow();
    expect(() => schema.input.parse({ fileId: 'F1', parents: ['P1', 'P2'] })).toThrow();
  });
});
