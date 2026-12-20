import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { drive_v3 } from '@googleapis/drive';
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
  dir = await realpath(await mkdtemp(join(tmpdir(), 'drive-get-operation-')));
});
afterEach(async () => {
  delete process.env['GOOGLE_MCP_FILES_DIR'];
  await rm(dir, { recursive: true, force: true });
});

const URI = 'https://docs.usercontent.google.com/videos/d/V1/startdownload?exportId=E1';

/** What the handler sent: the arguments of `operations.get`, or the request for the content. */
type Call = { get: unknown[] } | { content: unknown };
type Answer = { status: number; headers: Headers; data: Readable };

/**
 * A Drive whose `operations.get` plays `operations` in order (repeating the
 * last), and whose auth transport plays `contents` the same way; both record
 * what they were sent, in order.
 */
function fakeDrive(
  calls: Call[],
  operations: drive_v3.Schema$Operation[],
  contents: (() => Answer)[] = [],
): drive_v3.Drive {
  return {
    operations: {
      get: async (...args: unknown[]) => {
        calls.push({ get: args });
        return { data: operations.length > 1 ? operations.shift() : operations[0] };
      },
    },
    context: {
      _options: {
        auth: {
          request: async (options: unknown) => {
            calls.push({ content: options });
            const content = contents.length > 1 ? contents.shift() : contents[0];
            if (content === undefined) throw new Error('unexpected request for the content');
            return content();
          },
        },
      },
    },
  } as unknown as drive_v3.Drive;
}

const served = (body: Readable, type = 'video/mp4'): Answer => ({
  status: 200,
  headers: new Headers({ 'content-type': type }),
  data: body,
});

const pending: drive_v3.Schema$Operation = { name: 'OP1', done: false };
const done: drive_v3.Schema$Operation = {
  name: 'OP1',
  done: true,
  response: {
    '@type': 'type.googleapis.com/google.apps.drive.v3.DownloadFileResponse',
    downloadUri: URI,
    partialDownloadAllowed: false,
  },
};
const read = { get: [{ name: 'OP1' }] };
const contentRequest = {
  content: { url: URI, responseType: 'stream', validateStatus: expect.any(Function) },
};

describe('get_operation', () => {
  it('reports an operation still in progress, requesting no content and writing nothing', async () => {
    const calls: Call[] = [];
    const result = await handler(fakeDrive(calls, [pending]), {
      name: 'OP1',
      savePath: join(dir, 'clip.mp4'),
    });
    expect(calls).toEqual([read]);
    expect(result).toEqual({ name: 'OP1', done: false });
    expect(() => schema.output.parse(result)).not.toThrow();
    expect(await readdir(dir)).toEqual([]);
  });

  it('follows an operation from pending to done, saving only the finished content', async () => {
    const calls: Call[] = [];
    const savePath = join(dir, 'clip.mp4');
    const drive = fakeDrive(
      calls,
      [pending, { name: 'OP1' }, done],
      [() => served(Readable.from([Buffer.from('mp4 '), Buffer.from('bytes')]))],
    );
    const args = { name: 'OP1', savePath };

    expect(await handler(drive, args)).toEqual({ name: 'OP1', done: false });
    expect(await handler(drive, args)).toEqual({ name: 'OP1', done: false });
    expect(await readdir(dir)).toEqual([]);

    const result = await handler(drive, args);
    expect(result).toEqual({
      name: 'OP1',
      done: true,
      file: { path: savePath, mimeType: 'video/mp4', size: 9 },
    });
    expect(() => schema.output.parse(result)).not.toThrow();
    expect(await readFile(savePath, 'utf8')).toBe('mp4 bytes');
    expect(calls).toEqual([read, read, read, contentRequest]);
  });

  it('reports an operation that failed, requesting no content and writing nothing', async () => {
    const calls: Call[] = [];
    const failed = { name: 'OP1', done: true, error: { code: 13, message: 'Internal error.' } };
    const result = await handler(fakeDrive(calls, [failed]), {
      name: 'OP1',
      savePath: join(dir, 'clip.mp4'),
    });
    expect(calls).toEqual([read]);
    expect(result).toEqual({
      name: 'OP1',
      done: true,
      error: { code: 13, message: 'Internal error.' },
    });
    expect(() => schema.output.parse(result)).not.toThrow();
    expect(await readdir(dir)).toEqual([]);
  });

  it('saves again on a second read, after an interrupted one left savePath as it was', async () => {
    const calls: Call[] = [];
    const savePath = join(dir, 'clip.mp4');
    await writeFile(savePath, 'earlier');
    const interrupted = () =>
      Readable.from(
        (async function* () {
          yield Buffer.from('mp4 ');
          throw new Error('socket hang up');
        })(),
      );
    const drive = fakeDrive(
      calls,
      [done],
      [() => served(interrupted()), () => served(Readable.from([Buffer.from('mp4 bytes')]))],
    );
    const args = { name: 'OP1', savePath };

    await expect(handler(drive, args)).rejects.toThrow(
      'Operation OP1 is done, but its content was not saved; get_operation with that name ' +
        `tries again. Saving to ${savePath} failed, and that path is as it was: ` +
        'the transfer from Drive stopped before the content ended',
    );
    expect(await readFile(savePath, 'utf8')).toBe('earlier');
    expect(await readdir(dir)).toEqual(['clip.mp4']);

    const result = await handler(drive, args);
    expect(result.file).toEqual({ path: savePath, mimeType: 'video/mp4', size: 9 });
    expect(await readFile(savePath, 'utf8')).toBe('mp4 bytes');
    expect(calls).toEqual([read, contentRequest, read, contentRequest]);
  });

  it('tells the caller of no download URI when the request for the content fails', async () => {
    const calls: Call[] = [];
    const savePath = join(dir, 'clip.mp4');
    await writeFile(savePath, 'earlier');
    const uri = `${URI}&marker=PRIVATE_TEST`;
    const finished = { ...done, response: { ...done.response, downloadUri: uri } };
    const refused = () => {
      throw Object.assign(new Error(`request to ${uri} failed, reason: connect ECONNREFUSED`), {
        code: 'ECONNREFUSED',
      });
    };
    const drive = fakeDrive(
      calls,
      [finished],
      [refused, () => served(Readable.from([Buffer.from('mp4 bytes')]))],
    );
    const args = { name: 'OP1', savePath };

    const result = await callOperation(service.operations, drive, 'get_operation', args);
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
    for (const part of ['https://', 'google.com', 'exportId', 'PRIVATE_TEST']) {
      expect(told).not.toContain(part);
    }
    expect(await readFile(savePath, 'utf8')).toBe('earlier');
    expect(await readdir(dir)).toEqual(['clip.mp4']);

    // The retry the error names saves the content.
    const again = await callOperation(service.operations, drive, 'get_operation', args);
    expect(again.structuredContent).toEqual({
      name: 'OP1',
      done: true,
      file: { path: savePath, mimeType: 'video/mp4', size: 9 },
    });
    expect(await readFile(savePath, 'utf8')).toBe('mp4 bytes');
  });

  it('passes on the refusal Drive gives for an operation it no longer serves', async () => {
    const refusing = {
      operations: {
        get: async () => {
          throw new Error('The caller does not have permission');
        },
      },
    } as unknown as drive_v3.Drive;
    await expect(
      handler(refusing, { name: 'OP1', savePath: join(dir, 'clip.mp4') }),
    ).rejects.toThrow('The caller does not have permission');
    expect(await readdir(dir)).toEqual([]);
  });

  it('refuses a savePath the guard does not permit, without calling Drive or writing', async () => {
    const calls: Call[] = [];
    const drive = fakeDrive(calls, [done], [() => served(Readable.from(['x']))]);
    const config = process.env['GOOGLE_MCP_DIR'] ?? '';
    await expect(
      handler(drive, { name: 'OP1', savePath: join(config, 'tokens', 'me.json') }),
    ).rejects.toThrow(/is refused: file paths may not reach the suite's credentials/);
    expect(await readFile(join(config, 'tokens', 'me.json'), 'utf8')).toContain('fake-refresh');

    const allowed = join(dir, 'allowed');
    await mkdir(allowed);
    process.env['GOOGLE_MCP_FILES_DIR'] = allowed;
    await expect(
      handler(drive, { name: 'OP1', savePath: join(dir, 'escaped.mp4') }),
    ).rejects.toThrow(/is refused: it is outside GOOGLE_MCP_FILES_DIR/);
    await expect(handler(drive, { name: 'OP1', savePath: allowed })).rejects.toThrow(
      /is refused: it is a directory, and savePath must name a file/,
    );
    expect(calls).toEqual([]);
    await expect(lstat(join(dir, 'escaped.mp4'))).rejects.toThrow(/ENOENT/);
    expect(await readdir(allowed)).toEqual([]);
  });

  it('requires an operation name and an absolute savePath, and takes no unknown input', () => {
    const input = { name: 'OP1', savePath: '/tmp/clip.mp4' };
    expect(schema.input.safeParse(input).success).toBe(true);
    expect(schema.input.safeParse({ ...input, name: '' }).success).toBe(false);
    expect(schema.input.safeParse({ ...input, savePath: 'clip.mp4' }).success).toBe(false);
    expect(schema.input.safeParse({ name: 'OP1' }).success).toBe(false);
    expect(schema.input.safeParse({ savePath: '/tmp/clip.mp4' }).success).toBe(false);
    expect(schema.input.safeParse({ ...input, fileId: 'V1' }).success).toBe(false);
  });
});
