import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { drive_v3 } from '@googleapis/drive';
import { MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { fakeCredentials } from '../../../lib/testing/fake-credentials.js';
import { METHOD_FILE_FIELDS } from '../../lib/file.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

const SESSION =
  'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=U1';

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

/**
 * A Drive client whose auth transport answers the session request with a
 * session URI and each later request through `respond`, recording what it
 * was sent. Chunks are recorded by length: the upload reuses their buffer.
 */
function fakeDrive(sent: Sent[], respond: (request: Sent) => Answer): drive_v3.Drive {
  const request = async (options: Sent) => {
    sent.push(
      Buffer.isBuffer(options.data)
        ? { ...options, data: `${options.data.byteLength} bytes` }
        : options,
    );
    return options.method === 'POST'
      ? { status: 200, headers: new Headers({ location: SESSION }), data: '' }
      : respond(options);
  };
  return { context: { _options: { auth: { request } } } } as unknown as drive_v3.Drive;
}

const completed = (data: drive_v3.Schema$File) => () => ({
  status: 200,
  headers: new Headers(),
  data,
});

let restoreCredentials: () => void;
let dir: string;
let report: string;
beforeAll(async () => {
  restoreCredentials = fakeCredentials('me');
  dir = await mkdtemp(join(tmpdir(), 'drive-create-from-path-'));
  report = join(dir, 'report.pdf');
  await writeFile(report, '%PDF-1.7 test');
});
afterAll(async () => {
  restoreCredentials();
  await rm(dir, { recursive: true, force: true });
});

describe('create_file_from_path', () => {
  it('creates the file named for the path, with one resumable session', async () => {
    const sent: Sent[] = [];
    const result = await handler(
      fakeDrive(sent, completed({ id: 'F1', name: 'report.pdf', size: '13' })),
      schema.input.parse({ path: report }),
    );
    expect(sent).toEqual([
      {
        method: 'POST',
        url: 'https://www.googleapis.com/upload/drive/v3/files',
        params: { uploadType: 'resumable', fields: METHOD_FILE_FIELDS, supportsAllDrives: true },
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Length': '13',
        },
        data: '{"name":"report.pdf"}',
        responseType: 'json',
        validateStatus: expect.any(Function),
      },
      {
        method: 'PUT',
        url: SESSION,
        headers: { 'Content-Range': 'bytes 0-12/13' },
        data: '13 bytes',
        responseType: 'json',
        validateStatus: expect.any(Function),
      },
    ]);
    expect(result).toEqual({ id: 'F1', title: 'report.pdf', fileSize: '13' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('sends the given name, MIME type, parent, and description', async () => {
    const sent: Sent[] = [];
    const result = await handler(
      fakeDrive(
        sent,
        completed({
          id: 'F2',
          name: 'Q3 report',
          parents: ['P1'],
          mimeType: 'application/pdf',
          description: 'Quarterly numbers',
        }),
      ),
      schema.input.parse({
        path: report,
        name: 'Q3 report',
        mimeType: 'application/pdf',
        parents: ['P1'],
        description: 'Quarterly numbers',
      }),
    );
    expect(sent[0]?.headers).toEqual({
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': '13',
      'X-Upload-Content-Type': 'application/pdf',
    });
    expect(JSON.parse(String(sent[0]?.data))).toEqual({
      name: 'Q3 report',
      parents: ['P1'],
      description: 'Quarterly numbers',
    });
    expect(result).toEqual({
      id: 'F2',
      title: 'Q3 report',
      parentId: 'P1',
      mimeType: 'application/pdf',
      description: 'Quarterly numbers',
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('sends a file over the inline cap in 8 MiB chunks, from each acknowledged byte', async () => {
    // Sparse, so the test writes nothing: one byte past what the content tools accept.
    const large = join(dir, 'large.bin');
    await writeFile(large, '');
    const size = MAX_DOWNLOAD_BYTES + 1;
    await truncate(large, size);
    const sent: Sent[] = [];
    const result = await handler(
      fakeDrive(sent, (request) => {
        const last = Number(/-(\d+)\//.exec(request.headers?.['Content-Range'] ?? '')?.[1]);
        return last === size - 1
          ? { status: 201, headers: new Headers(), data: { id: 'F3', size: String(size) } }
          : { status: 308, headers: new Headers({ range: `bytes=0-${last}` }), data: '' };
      }),
      schema.input.parse({ path: large }),
    );
    expect(sent[0]?.headers?.['X-Upload-Content-Length']).toBe('26214401');
    expect(
      sent.slice(1).map((request) => [request.headers?.['Content-Range'], request.data]),
    ).toEqual([
      ['bytes 0-8388607/26214401', '8388608 bytes'],
      ['bytes 8388608-16777215/26214401', '8388608 bytes'],
      ['bytes 16777216-25165823/26214401', '8388608 bytes'],
      ['bytes 25165824-26214400/26214401', '1048577 bytes'],
    ]);
    // Drive takes chunks in multiples of 256 KiB, except the last.
    expect(8388608 % (256 * 1024)).toBe(0);
    expect(result).toEqual({ id: 'F3', fileSize: '26214401' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('reports no file when Drive ends the session', async () => {
    const sent: Sent[] = [];
    await expect(
      handler(
        fakeDrive(sent, () => ({
          status: 404,
          headers: new Headers(),
          data: { error: { message: 'Upload session not found.' } },
        })),
        schema.input.parse({ path: report }),
      ),
    ).rejects.toThrow(
      'The upload did not complete: Drive ended the session (HTTP 404: Upload session not found.).',
    );
  });

  describe('refuses the path before contacting Drive', () => {
    async function refused(path: string, message: RegExp) {
      const sent: Sent[] = [];
      await expect(
        handler(fakeDrive(sent, completed({ id: 'never' })), schema.input.parse({ path })),
      ).rejects.toThrow(message);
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

  it('uploads a file inside GOOGLE_MCP_FILES_DIR', async () => {
    process.env['GOOGLE_MCP_FILES_DIR'] = dir;
    try {
      const sent: Sent[] = [];
      const result = await handler(
        fakeDrive(sent, completed({ id: 'F4' })),
        schema.input.parse({ path: report }),
      );
      expect(sent).toHaveLength(2);
      expect(result).toEqual({ id: 'F4' });
    } finally {
      delete process.env['GOOGLE_MCP_FILES_DIR'];
    }
  });

  it('rejects malformed input before the handler runs', () => {
    const rejects = (input: object, message: RegExp) =>
      expect(() => schema.input.parse(input)).toThrow(message);
    rejects({ path: 'report.pdf' }, /must be an absolute path/);
    rejects({ path: './report.pdf' }, /must be an absolute path/);
    rejects({}, /path/);
    rejects({ path: report, name: '' }, /name/);
    rejects({ path: report, mimeType: 'pdf' }, /must be a type\/subtype MIME type/);
    rejects({ path: report, mimeType: 'text/plain; charset=utf-8' }, /must be a type\/subtype/);
    rejects(
      { path: report, mimeType: 'application/vnd.google-apps.document' },
      /must not be a Google Workspace type/,
    );
    rejects({ path: report, parents: [] }, /parents/);
    rejects({ path: report, parents: ['P1', 'P2'] }, /parents/);
    rejects({ path: report, base64Content: 'AAAA' }, /base64Content/);
  });
});
