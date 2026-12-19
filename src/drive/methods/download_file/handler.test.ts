import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { drive_v3 } from '@googleapis/drive';
import { MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { callOperation } from '../../../lib/server.js';
import { fakeCredentials } from '../../../lib/testing/fake-credentials.js';
import { service } from '../../service.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

// savePath is checked against the config directory; point it at a throwaway
// one so the check never stats a real ~/.google-mcp.
let restoreCredentials: () => void;
beforeAll(() => {
  restoreCredentials = fakeCredentials('me');
});
afterAll(() => restoreCredentials());

let dir: string;
beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), 'drive-download-file-')));
});
afterEach(async () => {
  delete process.env['GOOGLE_MCP_FILES_DIR'];
  await rm(dir, { recursive: true, force: true });
});

const URI = 'https://www.googleapis.com/drive/v3/files/B1?alt=media&source=downloadUrl';

/** What the handler sent: the arguments of `files.download`, or the request for the content. */
type Call = { download: unknown[] } | { content: unknown };
type Answer = { status: number; headers: Headers; data: Readable };

/**
 * A Drive whose `files.download` answers with `operation`, and whose auth
 * transport answers the request for the content with `content()`; both record
 * what they were sent, in order.
 */
function fakeDrive(
  calls: Call[],
  operation: drive_v3.Schema$Operation,
  content: () => Answer = () => {
    throw new Error('unexpected request for the content');
  },
): drive_v3.Drive {
  return {
    files: {
      download: async (...args: unknown[]) => {
        calls.push({ download: args });
        return { data: operation };
      },
    },
    context: {
      _options: {
        auth: {
          request: async (options: unknown) => {
            calls.push({ content: options });
            return content();
          },
        },
      },
    },
  } as unknown as drive_v3.Drive;
}

const served = (body: Readable, type: string): Answer => ({
  status: 200,
  headers: new Headers({ 'content-type': type }),
  data: body,
});

// Drive leaves `done` out of a pending operation, which can already carry a `response` key.
const pending: drive_v3.Schema$Operation = {
  name: 'OP1',
  metadata: { '@type': 'type.googleapis.com/google.apps.drive.v3.DownloadFileMetadata' },
  response: { '@type': 'type.googleapis.com/google.apps.drive.v3.DownloadFileResponse' },
};
const done: drive_v3.Schema$Operation = {
  ...pending,
  done: true,
  response: {
    '@type': 'type.googleapis.com/google.apps.drive.v3.DownloadFileResponse',
    downloadUri: URI,
    partialDownloadAllowed: true,
  },
};
const contentRequest = {
  content: { url: URI, responseType: 'stream', validateStatus: expect.any(Function) },
};

describe('download_file', () => {
  it('starts a video download and reports the pending operation, writing nothing', async () => {
    const calls: Call[] = [];
    const result = await handler(fakeDrive(calls, pending), {
      fileId: 'V1',
      mimeType: 'video/mp4',
      savePath: join(dir, 'clip.mp4'),
    });
    expect(calls).toEqual([{ download: [{ fileId: 'V1', mimeType: 'video/mp4' }] }]);
    expect(result).toEqual({ name: 'OP1', done: false });
    expect(() => schema.output.parse(result)).not.toThrow();
    expect(await readdir(dir)).toEqual([]);
  });

  it('starts a blob download by file ID alone, or with a revision', async () => {
    const calls: Call[] = [];
    const drive = fakeDrive(calls, pending);
    await handler(drive, { fileId: 'B1', savePath: join(dir, 'blob.bin') });
    await handler(drive, { fileId: 'B1', revisionId: 'R7', savePath: join(dir, 'blob.bin') });
    expect(calls).toEqual([
      { download: [{ fileId: 'B1' }] },
      { download: [{ fileId: 'B1', revisionId: 'R7' }] },
    ]);
    expect(await readdir(dir)).toEqual([]);
  });

  it('saves the content when the operation is already done, and returns the receipt', async () => {
    const calls: Call[] = [];
    const savePath = join(dir, 'nested', 'blob.bin');
    const bytes = Buffer.from([0x00, 0xff, 0x10, 0x80, 0x7f]);
    const result = await handler(
      fakeDrive(calls, done, () =>
        served(Readable.from([bytes.subarray(0, 2), bytes.subarray(2)]), 'application/pdf'),
      ),
      { fileId: 'B1', savePath },
    );
    expect(calls).toEqual([{ download: [{ fileId: 'B1' }] }, contentRequest]);
    expect(result).toEqual({
      name: 'OP1',
      done: true,
      file: { path: savePath, mimeType: 'application/pdf', size: 5 },
    });
    expect(() => schema.output.parse(result)).not.toThrow();
    expect((await readFile(savePath)).equals(bytes)).toBe(true);
    expect(await readdir(join(dir, 'nested'))).toEqual(['blob.bin']);
  });

  it('streams content past the inline cap to disk', async () => {
    const megabyte = Buffer.alloc(1024 * 1024, 0x61);
    const body = Readable.from(
      (function* () {
        for (let sent = 0; sent <= MAX_DOWNLOAD_BYTES; sent += megabyte.byteLength) yield megabyte;
      })(),
    );
    const savePath = join(dir, 'large.mp4');
    const result = await handler(
      fakeDrive([], done, () => served(body, 'video/mp4')),
      { fileId: 'V1', savePath },
    );
    expect(result.file).toEqual({ path: savePath, mimeType: 'video/mp4', size: 27262976 });
    expect(result.file?.size).toBeGreaterThan(MAX_DOWNLOAD_BYTES);
    expect((await stat(savePath)).size).toBe(27262976);
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('reports an operation that failed, requesting no content and writing nothing', async () => {
    const calls: Call[] = [];
    const failed = {
      name: 'OP1',
      done: true,
      error: { code: 3, message: 'Revision unsupported.' },
    };
    const result = await handler(fakeDrive(calls, failed), {
      fileId: 'B1',
      revisionId: 'R7',
      savePath: join(dir, 'blob.bin'),
    });
    expect(calls).toEqual([{ download: [{ fileId: 'B1', revisionId: 'R7' }] }]);
    expect(result).toEqual({
      name: 'OP1',
      done: true,
      error: { code: 3, message: 'Revision unsupported.' },
    });
    expect(() => schema.output.parse(result)).not.toThrow();
    expect(await readdir(dir)).toEqual([]);
  });

  it('names the operation when the content is interrupted, and leaves savePath as it was', async () => {
    const savePath = join(dir, 'clip.mp4');
    const interrupted = () =>
      Readable.from(
        (async function* () {
          yield Buffer.from('partial');
          throw new Error('socket hang up');
        })(),
      );
    await expect(
      handler(
        fakeDrive([], done, () => served(interrupted(), 'video/mp4')),
        {
          fileId: 'V1',
          savePath,
        },
      ),
    ).rejects.toThrow(
      'Operation OP1 is done, but its content was not saved; get_operation with that name ' +
        `tries again. Saving to ${savePath} failed, and that path is as it was: ` +
        'the transfer from Drive stopped before the content ended',
    );
    await expect(lstat(savePath)).rejects.toThrow(/ENOENT/);
    expect(await readdir(dir)).toEqual([]);
  });

  it('tells the caller of no download URI when the request for the content fails', async () => {
    const savePath = join(dir, 'clip.mp4');
    await writeFile(savePath, 'earlier');
    const uri = `${URI}&marker=PRIVATE_TEST`;
    const finished = { ...done, response: { ...done.response, downloadUri: uri } };
    const refused = () => {
      throw Object.assign(new Error(`request to ${uri} failed, reason: connect ECONNREFUSED`), {
        code: 'ECONNREFUSED',
      });
    };
    const result = await callOperation(
      service.operations,
      fakeDrive([], finished, refused),
      'download_file',
      { fileId: 'V1', savePath },
    );
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(result.content).toEqual([
      {
        type: 'text',
        text:
          'Error: Operation OP1 is done, but its content was not saved; get_operation with ' +
          'that name tries again. The request for the content failed before Drive answered ' +
          '(ECONNREFUSED).',
      },
    ]);
    const told = JSON.stringify(result);
    for (const part of ['https://', 'googleapis.com', 'alt=media', 'PRIVATE_TEST']) {
      expect(told).not.toContain(part);
    }
    expect(await readFile(savePath, 'utf8')).toBe('earlier');
    expect(await readdir(dir)).toEqual(['clip.mp4']);
  });

  it('starts no operation when Drive refuses the request', async () => {
    const refusing = {
      files: {
        download: async () => {
          throw new Error('File not found: B1.');
        },
      },
    } as unknown as drive_v3.Drive;
    await expect(
      handler(refusing, { fileId: 'B1', savePath: join(dir, 'nested', 'blob.bin') }),
    ).rejects.toThrow('File not found: B1.');
    expect(await readdir(dir)).toEqual([]);
  });

  it('refuses a savePath that reaches the credentials, without calling Drive or writing', async () => {
    const calls: Call[] = [];
    const config = process.env['GOOGLE_MCP_DIR'] ?? '';
    const token = join(config, 'tokens', 'me.json');
    const drive = fakeDrive(calls, done, () => served(Readable.from(['x']), 'text/plain'));
    await expect(handler(drive, { fileId: 'B1', savePath: token })).rejects.toThrow(
      /is refused: file paths may not reach the suite's credentials/,
    );
    expect(await readFile(token, 'utf8')).toContain('fake-refresh');

    // An alias: a symlink to the config directory itself.
    await symlink(config, join(dir, 'cfg'));
    await expect(
      handler(drive, { fileId: 'B1', savePath: join(dir, 'cfg', 'new.bin') }),
    ).rejects.toThrow(/is refused: file paths may not reach the suite's credentials/);
    await expect(lstat(join(config, 'new.bin'))).rejects.toThrow(/ENOENT/);
    expect(calls).toEqual([]);
  });

  it('refuses a savePath outside GOOGLE_MCP_FILES_DIR, or a directory, without calling Drive', async () => {
    const calls: Call[] = [];
    const allowed = join(dir, 'allowed');
    await mkdir(allowed);
    process.env['GOOGLE_MCP_FILES_DIR'] = allowed;
    const drive = fakeDrive(calls, done, () => served(Readable.from(['x']), 'text/plain'));
    for (const savePath of [join(dir, 'escaped.bin'), join(allowed, '..', 'escaped.bin')]) {
      await expect(handler(drive, { fileId: 'B1', savePath })).rejects.toThrow(
        /is refused: it is outside GOOGLE_MCP_FILES_DIR/,
      );
    }
    await expect(handler(drive, { fileId: 'B1', savePath: allowed })).rejects.toThrow(
      /is refused: it is a directory, and savePath must name a file/,
    );
    expect(calls).toEqual([]);
    expect(await readdir(dir)).toEqual(['allowed']);
    expect(await readdir(allowed)).toEqual([]);

    const inside = join(allowed, 'kept.bin');
    const result = await handler(drive, { fileId: 'B1', savePath: inside });
    expect(result.file?.path).toBe(inside);
    expect(calls).toHaveLength(2);
  });

  it('requires a file ID and an absolute savePath, and takes no unknown input', () => {
    const input = { fileId: 'B1', savePath: '/tmp/blob.bin' };
    expect(schema.input.safeParse(input).success).toBe(true);
    expect(
      schema.input.safeParse({ ...input, mimeType: 'video/mp4', revisionId: 'R7' }).success,
    ).toBe(true);
    expect(schema.input.safeParse({ ...input, savePath: 'blob.bin' }).success).toBe(false);
    expect(schema.input.safeParse({ fileId: 'B1' }).success).toBe(false);
    expect(schema.input.safeParse({ savePath: '/tmp/blob.bin' }).success).toBe(false);
    expect(schema.input.safeParse({ ...input, acknowledgeAbuse: true }).success).toBe(false);
  });
});
