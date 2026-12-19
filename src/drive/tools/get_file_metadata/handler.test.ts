import { describe, expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { TOOL_FILE_FIELDS } from '../../lib/file.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params?: drive_v3.Params$Resource$Files$Get };

function fakeDrive(captured: Captured, data: drive_v3.Schema$File): drive_v3.Drive {
  return {
    files: {
      get: async (params: drive_v3.Params$Resource$Files$Get) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as drive_v3.Drive;
}

describe('get_file_metadata', () => {
  it('requests the toolset projection fields and projects the file', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeDrive(captured, {
        id: 'F1',
        name: 'Q2 plan',
        mimeType: 'application/pdf',
        size: '2048',
        owners: [{ emailAddress: 'a@b.example' }],
      }),
      { fileId: 'F1' },
    );
    expect(captured.params).toEqual({
      fileId: 'F1',
      fields: TOOL_FILE_FIELDS,
      supportsAllDrives: true,
    });
    expect(result).toEqual({
      id: 'F1',
      title: 'Q2 plan',
      mimeType: 'application/pdf',
      fileSize: '2048',
      owner: 'a@b.example',
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('selects owner and editor details without forwarding hosted options', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeDrive(captured, {
        id: 'F1',
        owners: [{ displayName: 'Alex' }],
        lastModifyingUser: { displayName: 'Jo', emailAddress: 'jo@example.com' },
      }),
      schema.input.parse({
        fileId: 'F1',
        includeRichMetadata: true,
        includeExternalityState: true,
        snippetVerbosity: 'MAX_ALLOWED',
      }),
    );
    expect(captured.params).toEqual({
      fileId: 'F1',
      supportsAllDrives: true,
      fields:
        TOOL_FILE_FIELDS.replace('owners(emailAddress)', 'owners(emailAddress,displayName)') +
        ',lastModifyingUser(displayName,emailAddress)',
    });
    expect(schema.output.parse(result)).toEqual({
      id: 'F1',
      ownerName: 'Alex',
      lastModifyingUserName: 'Jo',
      lastModifyingUserEmail: 'jo@example.com',
    });
  });

  it('validates snippet selection even though REST has no snippets', () => {
    for (const snippetVerbosity of [
      'UNSPECIFIED',
      'BRIEF',
      'MEDIUM',
      'DETAILED',
      'MAX_ALLOWED',
    ] as const) {
      const args = { fileId: 'F1', snippetVerbosity };
      expect(schema.input.parse(args)).toEqual(args);
      expect(schema.input.safeParse({ ...args, excludeContentSnippets: true }).success).toBe(false);
    }
    expect(schema.input.safeParse({ fileId: 'F1', snippetVerbosity: 'SHORT' }).success).toBe(false);
  });
});
