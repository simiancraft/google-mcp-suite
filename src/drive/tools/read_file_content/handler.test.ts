import { describe, expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = {
  getParams: drive_v3.Params$Resource$Files$Get[];
  exportParams?: drive_v3.Params$Resource$Files$Export;
  options: unknown[];
};

function fakeDrive(captured: Captured, meta: drive_v3.Schema$File, body: string): drive_v3.Drive {
  return {
    files: {
      get: async (params: drive_v3.Params$Resource$Files$Get, options?: unknown) => {
        captured.getParams.push(params);
        if (options) {
          captured.options.push(options);
        }
        if (params.alt === 'media') {
          return { data: new TextEncoder().encode(body).buffer };
        }
        return { data: meta };
      },
      export: async (params: drive_v3.Params$Resource$Files$Export, options?: unknown) => {
        captured.exportParams = params;
        captured.options.push(options);
        return { data: new TextEncoder().encode(body).buffer };
      },
    },
  } as unknown as drive_v3.Drive;
}

describe('read_file_content', () => {
  it('exports Google-native files to their text representation', async () => {
    const captured: Captured = { getParams: [], options: [] };
    const result = await handler(
      fakeDrive(
        captured,
        { id: 'F1', mimeType: 'application/vnd.google-apps.spreadsheet' },
        'a,b\n1,2',
      ),
      { fileId: 'F1' },
    );
    expect(captured.getParams[0]).toEqual({
      fileId: 'F1',
      fields: 'mimeType,size,name,webViewLink,driveId',
      supportsAllDrives: true,
    });
    expect(captured.exportParams).toEqual({ fileId: 'F1', mimeType: 'text/csv' });
    expect(captured.options).toEqual([{ responseType: 'arraybuffer' }]);
    expect(result).toEqual({ fileContent: 'a,b\n1,2', textFormattingNotSupported: false });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('downloads text-like blobs as UTF-8', async () => {
    const captured: Captured = { getParams: [], options: [] };
    const result = await handler(
      fakeDrive(captured, { id: 'F2', mimeType: 'text/markdown' }, '# notes'),
      { fileId: 'F2', includeComments: true },
    );
    expect(captured.getParams[1]).toEqual({ fileId: 'F2', alt: 'media', supportsAllDrives: true });
    expect(schema.output.parse(result)).toEqual({
      fileContent: '# notes',
      textFormattingNotSupported: false,
      commentsNotSupported: true,
    });
  });

  it('reads every page of threads only on request and links posts by ID', async () => {
    const captured: Captured = { getParams: [], options: [] };
    const drive = fakeDrive(
      captured,
      {
        mimeType: 'application/vnd.google-apps.document',
        name: 'Minutes',
        webViewLink: 'https://example.org/doc',
        driveId: 'D',
      },
      'Agenda',
    );
    const calls: drive_v3.Params$Resource$Comments$List[] = [];
    const modifiedTime = '2026-12-01T00:00:00Z';
    drive.comments = {
      list: async (params: drive_v3.Params$Resource$Comments$List) => {
        calls.push(params);
        return {
          data: params.pageToken
            ? { comments: [{ id: 'C2', resolved: true }, { id: 'C3' }] }
            : {
                nextPageToken: 'next',
                comments: [
                  {
                    id: 'C1',
                    resolved: false,
                    content: 'When?',
                    author: { displayName: 'Jo' },
                    modifiedTime,
                    replies: [
                      { id: 'R1', content: 'Today', author: { displayName: 'Sam' }, modifiedTime },
                      { id: 'R2', deleted: true },
                    ],
                  },
                ],
              },
        };
      },
    } as unknown as drive_v3.Drive['comments'];
    const base = {
      title: 'Minutes',
      viewUrl: 'https://example.org/doc',
      sharedDriveId: 'D',
      textFormattingNotSupported: false,
    };
    expect(schema.output.parse(await handler(drive, { fileId: 'F' }))).toEqual({
      ...base,
      fileContent: 'Agenda',
    });
    expect(calls).toEqual([]);
    const args = schema.input.parse({ fileId: 'F', includeComments: true });
    const result = schema.output.parse(await handler(drive, args));
    const params = {
      fileId: 'F',
      fields:
        'nextPageToken,comments(id,content,author(displayName),modifiedTime,resolved,replies(id,content,author(displayName),modifiedTime,deleted))',
    };
    expect(calls).toEqual([params, { ...params, pageToken: 'next' }]);
    expect(result).toEqual({
      ...base,
      fileContent: 'Agenda\n[comment:C1]\n[comment:C2]\n[comment:C3]',
      commentThreads: [
        {
          commentId: 'C1',
          status: 'OPEN',
          headPost: { postId: 'C1', content: 'When?', authorName: 'Jo', modifiedTime },
          replies: [{ postId: 'R1', content: 'Today', authorName: 'Sam', modifiedTime }],
        },
        { commentId: 'C2', status: 'RESOLVED', headPost: { postId: 'C2' }, replies: [] },
        { commentId: 'C3', status: 'OPEN', headPost: { postId: 'C3' }, replies: [] },
      ],
    });
  });

  it('flags unsupported representations without fetching media or comments', async () => {
    const captured: Captured = { getParams: [], options: [] };
    const result = await handler(fakeDrive(captured, { mimeType: 'application/pdf' }, ''), {
      fileId: 'F',
      includeComments: true,
    });
    expect(schema.output.parse(result)).toEqual({
      fileContent: '',
      textFormattingNotSupported: true,
      commentsNotSupported: true,
    });
    const folder = await handler(
      fakeDrive(captured, { mimeType: 'application/vnd.google-apps.folder' }, ''),
      { fileId: 'G', includeComments: false },
    );
    expect(schema.output.parse(folder)).toEqual({
      fileContent: '',
      textFormattingNotSupported: true,
    });
    expect(captured.options).toEqual([]);
  });

  it('refuses an oversized body even when the metadata carries no size', async () => {
    const captured: Captured = { getParams: [], options: [] };
    const oversized = 'x'.repeat(26 * 1024 * 1024);
    await expect(
      handler(fakeDrive(captured, { id: 'F1', mimeType: 'text/csv' }, oversized), {
        fileId: 'F1',
      }),
    ).rejects.toThrow(
      'File content is 27262976 bytes; this server caps content reads at 26214400 bytes ' +
        '(25 MiB). download_file saves a larger file to a local path.',
    );
  });

  it('refuses a text blob over the 25 MiB ceiling', async () => {
    const captured: Captured = { getParams: [], options: [] };
    const oversized = String(26 * 1024 * 1024);
    await expect(
      handler(
        fakeDrive(captured, { id: 'F1', mimeType: 'text/csv', size: oversized }, 'never read'),
        { fileId: 'F1' },
      ),
    ).rejects.toThrow(
      'File is 27262976 bytes; this server caps content reads at 26214400 bytes (25 MiB). ' +
        'download_file saves a larger file to a local path.',
    );
    expect(captured.getParams).toHaveLength(1);
  });
});
