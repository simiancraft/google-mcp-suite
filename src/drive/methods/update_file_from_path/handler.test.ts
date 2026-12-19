import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { drive_v3 } from '@googleapis/drive';
import { MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { fakeCredentials } from '../../../lib/testing/fake-credentials.js';
import { METHOD_FILE_FIELDS } from '../../lib/file.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

const SESSION =
  'https://www.googleapis.com/upload/drive/v3/files/F1?uploadType=resumable&upload_id=U1';

type Sent = {
  method?: string;
  url?: string;
  params?: unknown;
  headers?: Record<string, string>;
  data?: string | Buffer;
  responseType?: string;
  validateStatus?: (status: number) => boolean;
};
type Answer = { status: number; headers: Headers; data: unknown };

const started = (): Answer => ({
  status: 200,
  headers: new Headers({ location: SESSION }),
  data: '',
});
const completed = (data: drive_v3.Schema$File) => (): Answer => ({
  status: 200,
  headers: new Headers(),
  data,
});

/**
 * A Drive client that answers the metadata read with `mimeType`, the session
 * request (the `PATCH`) through `start`, and each chunk through `respond`.
 * It records the read's params in `reads`, every upload request in `sent`
 * (a chunk by its length), and a copy of every chunk's bytes in `chunks`:
 * the upload reuses the chunk buffer.
 */
function fakeDrive({
  mimeType = 'application/pdf',
  start = started,
  respond,
}: {
  mimeType?: string | null;
  start?: () => Answer;
  respond: (request: Sent) => Answer;
}) {
  const reads: unknown[] = [];
  const sent: Sent[] = [];
  const chunks: Buffer[] = [];
  const request = async (options: Sent) => {
    if (Buffer.isBuffer(options.data)) {
      chunks.push(Buffer.from(options.data));
      sent.push({ ...options, data: `${options.data.byteLength} bytes` });
    } else {
      sent.push(options);
    }
    return options.method === 'PATCH' ? start() : respond(options);
  };
  const drive = {
    files: {
      get: async (params: unknown) => {
        reads.push(params);
        return { data: { mimeType } };
      },
    },
    context: { _options: { auth: { request } } },
  } as unknown as drive_v3.Drive;
  return { drive, reads, sent, chunks };
}

const CONTENT = '%PDF-1.7 replacement';

let restoreCredentials: () => void;
let dir: string;
let report: string;
beforeAll(async () => {
  restoreCredentials = fakeCredentials('me');
  dir = await mkdtemp(join(tmpdir(), 'drive-update-from-path-'));
  report = join(dir, 'report.pdf');
  await writeFile(report, CONTENT);
});
afterAll(async () => {
  restoreCredentials();
  await rm(dir, { recursive: true, force: true });
});

describe('update_file_from_path', () => {
  it("replaces the file's content with one resumable session on its ID", async () => {
    const { drive, reads, sent, chunks } = fakeDrive({
      respond: completed({ id: 'F1', name: 'Q3 report', mimeType: 'application/pdf', size: '20' }),
    });
    const result = await handler(drive, schema.input.parse({ fileId: 'F1', path: report }));
    expect(reads).toEqual([{ fileId: 'F1', fields: 'mimeType', supportsAllDrives: true }]);
    expect(sent).toEqual([
      {
        method: 'PATCH',
        url: 'https://www.googleapis.com/upload/drive/v3/files/F1',
        params: { uploadType: 'resumable', fields: METHOD_FILE_FIELDS, supportsAllDrives: true },
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Length': '20',
          // The type the file has now: omitting mimeType keeps it.
          'X-Upload-Content-Type': 'application/pdf',
        },
        data: '{}',
        responseType: 'json',
        validateStatus: expect.any(Function),
      },
      {
        method: 'PUT',
        url: SESSION,
        headers: { 'Content-Range': 'bytes 0-19/20' },
        data: '20 bytes',
        responseType: 'json',
        validateStatus: expect.any(Function),
      },
    ]);
    expect(Buffer.concat(chunks).toString()).toBe(CONTENT);
    expect(result).toEqual({
      id: 'F1',
      title: 'Q3 report',
      mimeType: 'application/pdf',
      fileSize: '20',
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('sends the given MIME type, and the file ID as one path segment', async () => {
    const { drive, reads, sent } = fakeDrive({
      mimeType: 'application/octet-stream',
      respond: completed({ id: 'a/b?c', mimeType: 'text/csv' }),
    });
    const result = await handler(
      drive,
      schema.input.parse({ fileId: 'a/b?c', path: report, mimeType: 'text/csv' }),
    );
    expect(reads).toEqual([{ fileId: 'a/b?c', fields: 'mimeType', supportsAllDrives: true }]);
    expect(sent[0]?.method).toBe('PATCH');
    expect(sent[0]?.url).toBe('https://www.googleapis.com/upload/drive/v3/files/a%2Fb%3Fc');
    expect(sent[0]?.headers).toEqual({
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': '20',
      'X-Upload-Content-Type': 'text/csv',
    });
    expect(sent[0]?.data).toBe('{}');
    expect(result).toEqual({ id: 'a/b?c', mimeType: 'text/csv' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('sends a replacement over the inline cap in 8 MiB chunks, byte for byte', async () => {
    // One byte past what upload_file_revision accepts.
    const size = MAX_DOWNLOAD_BYTES + 1;
    const bytes = randomBytes(size);
    const large = join(dir, 'large.bin');
    await writeFile(large, bytes);
    const { drive, sent, chunks } = fakeDrive({
      mimeType: 'application/octet-stream',
      respond: (request) => {
        const last = Number(/-(\d+)\//.exec(request.headers?.['Content-Range'] ?? '')?.[1]);
        return last === size - 1
          ? { status: 200, headers: new Headers(), data: { id: 'F1', size: String(size) } }
          : { status: 308, headers: new Headers({ range: `bytes=0-${last}` }), data: '' };
      },
    });
    const result = await handler(drive, schema.input.parse({ fileId: 'F1', path: large }));
    expect(sent[0]?.headers?.['X-Upload-Content-Length']).toBe('26214401');
    expect(
      sent.slice(1).map((request) => [request.url, request.headers?.['Content-Range']]),
    ).toEqual([
      [SESSION, 'bytes 0-8388607/26214401'],
      [SESSION, 'bytes 8388608-16777215/26214401'],
      [SESSION, 'bytes 16777216-25165823/26214401'],
      [SESSION, 'bytes 25165824-26214400/26214401'],
    ]);
    expect(Buffer.concat(chunks).equals(bytes)).toBe(true);
    expect(result).toEqual({ id: 'F1', fileSize: '26214401' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  describe('refuses the target before starting an upload', () => {
    async function refused(mimeType: string | null) {
      const { drive, reads, sent } = fakeDrive({ mimeType, respond: completed({ id: 'never' }) });
      await expect(
        handler(drive, schema.input.parse({ fileId: 'F1', path: report })),
      ).rejects.toThrow('update_file_from_path requires an existing blob file.');
      expect(reads).toHaveLength(1);
      expect(sent).toEqual([]);
    }

    it('when it is a Google Workspace file', async () => {
      await refused('application/vnd.google-apps.document');
      await refused('application/vnd.google-apps.folder');
    });

    it('when Drive reports no MIME type for it', async () => {
      await refused(null);
    });

    it('when Drive refuses the read', async () => {
      const { drive, sent } = fakeDrive({ respond: completed({ id: 'never' }) });
      drive.files.get = (async () => {
        throw new Error('File not found: F1.');
      }) as unknown as drive_v3.Drive['files']['get'];
      await expect(
        handler(drive, schema.input.parse({ fileId: 'F1', path: report })),
      ).rejects.toThrow('File not found: F1.');
      expect(sent).toEqual([]);
    });
  });

  describe('refuses the path before Drive is asked to change anything', () => {
    async function refused(path: string, message: RegExp) {
      const { drive, reads, sent } = fakeDrive({ respond: completed({ id: 'never' }) });
      await expect(handler(drive, schema.input.parse({ fileId: 'F1', path }))).rejects.toThrow(
        message,
      );
      // The metadata read is the only request: no session, and no bytes.
      expect(reads).toHaveLength(1);
      expect(sent).toEqual([]);
    }

    it('when it names a credential, directly or through a symlink', async () => {
      const token = join(process.env['GOOGLE_MCP_DIR'] ?? '', 'tokens', 'me.json');
      const alias = join(dir, 'token-alias.json');
      await symlink(token, alias);
      const credentials = /is refused: file paths may not reach the suite's credentials/;
      await refused(token, credentials);
      await refused(alias, credentials);
      await refused(join(process.env['GOOGLE_MCP_DIR'] ?? '', 'client_secret.json'), credentials);
    });

    it('when it escapes GOOGLE_MCP_FILES_DIR', async () => {
      const allowed = join(dir, 'allowed');
      await mkdir(allowed);
      await symlink(report, join(allowed, 'link.pdf'));
      process.env['GOOGLE_MCP_FILES_DIR'] = allowed;
      try {
        const outside = /is refused: it is outside GOOGLE_MCP_FILES_DIR/;
        await refused(report, outside);
        await refused(`${allowed}/../report.pdf`, outside);
        await refused(join(allowed, 'link.pdf'), outside);
      } finally {
        delete process.env['GOOGLE_MCP_FILES_DIR'];
      }
    });

    it('when it is a directory', async () => {
      await refused(dir, /is not a regular file/);
    });
  });

  it('replaces from a file inside GOOGLE_MCP_FILES_DIR', async () => {
    process.env['GOOGLE_MCP_FILES_DIR'] = dir;
    try {
      const { drive, sent } = fakeDrive({ respond: completed({ id: 'F1' }) });
      const result = await handler(drive, schema.input.parse({ fileId: 'F1', path: report }));
      expect(sent).toHaveLength(2);
      expect(result).toEqual({ id: 'F1' });
      expect(() => schema.output.parse(result)).not.toThrow();
    } finally {
      delete process.env['GOOGLE_MCP_FILES_DIR'];
    }
  });

  describe('reports no file when the transfer fails', () => {
    it('because Drive does not start the session', async () => {
      const { drive, sent } = fakeDrive({
        start: () => ({
          status: 403,
          headers: new Headers(),
          data: { error: { message: 'The user does not have sufficient permissions.' } },
        }),
        respond: completed({ id: 'never' }),
      });
      await expect(
        handler(drive, schema.input.parse({ fileId: 'F1', path: report })),
      ).rejects.toThrow(
        'Drive did not start the upload (HTTP 403: The user does not have sufficient permissions.).',
      );
      // No chunk follows a refused session.
      expect(sent).toHaveLength(1);
    });

    it('because Drive ends the session', async () => {
      const { drive } = fakeDrive({
        respond: () => ({
          status: 404,
          headers: new Headers(),
          data: { error: { message: 'Upload session not found.' } },
        }),
      });
      await expect(
        handler(drive, schema.input.parse({ fileId: 'F1', path: report })),
      ).rejects.toThrow(
        'The upload did not complete: Drive ended the session (HTTP 404: Upload session not found.).',
      );
    });
  });

  it('rejects malformed input before the handler runs', () => {
    const rejects = (input: object, message: RegExp) =>
      expect(() => schema.input.parse(input)).toThrow(message);
    rejects({ path: report }, /fileId/);
    rejects({ fileId: '', path: report }, /fileId/);
    rejects({ fileId: 'F1' }, /path/);
    rejects({ fileId: 'F1', path: 'report.pdf' }, /must be an absolute path/);
    rejects({ fileId: 'F1', path: './report.pdf' }, /must be an absolute path/);
    rejects({ fileId: 'F1', path: report, mimeType: 'pdf' }, /must be a type\/subtype MIME type/);
    rejects(
      { fileId: 'F1', path: report, mimeType: 'text/plain; charset=utf-8' },
      /must be a type\/subtype/,
    );
    rejects(
      { fileId: 'F1', path: report, mimeType: 'application/vnd.google-apps.document' },
      /must not be a Google Workspace type/,
    );
    // MIME types are case-insensitive, so the Workspace prefix is refused in any case.
    for (const mimeType of [
      'Application/Vnd.Google-Apps.Document',
      'APPLICATION/VND.GOOGLE-APPS.SPREADSHEET',
      'application/vnd.Google-apps.folder',
    ]) {
      expect(schema.input.safeParse({ fileId: 'F1', path: report, mimeType }).success).toBe(false);
      rejects({ fileId: 'F1', path: report, mimeType }, /must not be a Google Workspace type/);
    }
    rejects({ fileId: 'F1', path: report, name: 'renamed.pdf' }, /name/);
    rejects({ fileId: 'F1', path: report, base64Content: 'AAAA' }, /base64Content/);
  });
});
