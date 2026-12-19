import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { constants } from 'node:fs';
import { mkdir, mkdtemp, open, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { drive_v3 } from '@googleapis/drive';
import { fakeCredentials } from '../../lib/testing/fake-credentials.js';
import { resumableUpload, uploadPath } from './upload.js';

const SESSION =
  'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=U1';

type Sent = {
  method?: string;
  url?: string;
  params?: unknown;
  headers?: unknown;
  data?: string;
  responseType?: string;
  validateStatus?: (status: number) => boolean;
};
type Answer = { status: number; headers: Headers; data: unknown };
/** One scripted step: an answer, or a function that answers or throws (an interruption). */
type Step = Answer | (() => Answer | Promise<Answer>);

function answer(status: number, headers: Record<string, string> = {}, data: unknown = ''): Answer {
  return { status, headers: new Headers(headers), data };
}
const started = answer(200, { location: SESSION });
const acknowledged = (last: number) => answer(308, { range: `bytes=0-${last}` });
const interrupted = () => {
  throw new Error('socket hang up');
};

/**
 * A Drive client whose auth transport plays `steps` in order and records
 * what it was sent. Chunk bytes are copied as text when captured, because
 * the upload reuses one buffer.
 */
function fakeDrive(steps: Step[], sent: Sent[] = []): drive_v3.Drive {
  const request = async (options: Sent & { data?: string | Buffer }) => {
    sent.push({
      ...options,
      ...(options.data === undefined ? {} : { data: options.data.toString() }),
    });
    const step = steps.shift();
    if (step === undefined) throw new Error('unscripted request');
    return typeof step === 'function' ? step() : step;
  };
  return { context: { _options: { auth: { request } } } } as unknown as drive_v3.Drive;
}

const put = (range: string, data?: string) => ({
  method: 'PUT',
  url: SESSION,
  headers: { 'Content-Range': range },
  ...(data === undefined ? {} : { data }),
  responseType: 'json',
  validateStatus: expect.any(Function),
});

let restoreCredentials: () => void;
let dir: string;
let digits: string;
beforeAll(async () => {
  restoreCredentials = fakeCredentials('me');
  dir = await mkdtemp(join(tmpdir(), 'drive-upload-'));
  digits = join(dir, 'digits.txt');
  await writeFile(digits, '0123456789');
});
afterAll(async () => {
  restoreCredentials();
  await rm(dir, { recursive: true, force: true });
});

/** Upload `path` as a create in 4-byte chunks, recording each wait instead of sleeping. */
function upload(drive: drive_v3.Drive, path = digits, waits: number[] = []) {
  return resumableUpload(
    drive,
    {
      method: 'POST',
      url: 'https://www.googleapis.com/upload/drive/v3/files',
      params: { fields: 'id', supportsAllDrives: true },
      metadata: { name: 'digits.txt' },
      path,
      mimeType: 'text/plain',
    },
    {
      chunkBytes: 4,
      sleep: async (ms) => {
        waits.push(ms);
      },
    },
  );
}

describe('uploadPath', () => {
  it('accepts an absolute path and refuses a relative or empty one', () => {
    expect(uploadPath.parse('/srv/files/video.mp4')).toBe('/srv/files/video.mp4');
    expect(() => uploadPath.parse('files/video.mp4')).toThrow(/must be an absolute path/);
    expect(() => uploadPath.parse('')).toThrow();
  });
});

describe('resumableUpload', () => {
  it('starts a session, sends each chunk from the acknowledged byte, and returns the file', async () => {
    const sent: Sent[] = [];
    const waits: number[] = [];
    const file = { id: 'F1', name: 'digits.txt' };
    const result = await upload(
      fakeDrive([started, acknowledged(3), acknowledged(7), answer(200, {}, file)], sent),
      digits,
      waits,
    );
    expect(sent).toEqual([
      {
        method: 'POST',
        url: 'https://www.googleapis.com/upload/drive/v3/files',
        params: { uploadType: 'resumable', fields: 'id', supportsAllDrives: true },
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Length': '10',
          'X-Upload-Content-Type': 'text/plain',
        },
        data: '{"name":"digits.txt"}',
        responseType: 'json',
        validateStatus: expect.any(Function),
      },
      put('bytes 0-3/10', '0123'),
      put('bytes 4-7/10', '4567'),
      put('bytes 8-9/10', '89'),
    ]);
    expect(result).toEqual(file);
    expect(waits).toEqual([]);
  });

  it('accepts every status itself, so the transport never throws on one', async () => {
    const sent: Sent[] = [];
    await upload(fakeDrive([started, answer(201, {}, { id: 'F1' })], sent));
    expect(sent.map((request) => request.validateStatus?.(503))).toEqual([true, true]);
  });

  it('omits the content type header when no MIME type is given', async () => {
    const sent: Sent[] = [];
    await resumableUpload(fakeDrive([started, answer(200, {}, { id: 'F1' })], sent), {
      method: 'POST',
      url: 'https://www.googleapis.com/upload/drive/v3/files',
      params: {},
      metadata: {},
      path: digits,
    });
    expect(sent[0]?.headers).toEqual({
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': '10',
    });
    // The default chunk holds the whole ten-byte file.
    expect(sent[1]).toEqual(put('bytes 0-9/10', '0123456789'));
  });

  it('resends from a partial acknowledgement, not from the byte it sent', async () => {
    const sent: Sent[] = [];
    await upload(
      fakeDrive(
        [started, acknowledged(1), acknowledged(5), acknowledged(9), answer(200, {}, { id: 'F1' })],
        sent,
      ),
    );
    expect(sent.slice(1)).toEqual([
      put('bytes 0-3/10', '0123'),
      put('bytes 2-5/10', '2345'),
      put('bytes 6-9/10', '6789'),
      // Every byte acknowledged without a completion: ask for the outcome.
      put('bytes */10'),
    ]);
  });

  it('waits and resends when a 308 acknowledges nothing new', async () => {
    const sent: Sent[] = [];
    const waits: number[] = [];
    await upload(
      fakeDrive(
        [started, answer(308), acknowledged(3), acknowledged(3), answer(200, {}, { id: 'F1' })],
        sent,
      ),
      digits,
      waits,
    );
    expect(sent.slice(1)).toEqual([
      put('bytes 0-3/10', '0123'),
      put('bytes 0-3/10', '0123'),
      put('bytes 4-7/10', '4567'),
      put('bytes 4-7/10', '4567'),
    ]);
    // The stall count restarts once Drive acknowledges new bytes.
    expect(waits).toEqual([1000, 1000]);
  });

  it('asks Drive how much it holds after an interrupted chunk, then continues from there', async () => {
    const sent: Sent[] = [];
    const waits: number[] = [];
    await upload(
      fakeDrive(
        [
          started,
          acknowledged(3),
          interrupted,
          // Drive kept two bytes of the interrupted chunk.
          acknowledged(5),
          answer(200, {}, { id: 'F1' }),
        ],
        sent,
      ),
      digits,
      waits,
    );
    expect(sent.slice(1)).toEqual([
      put('bytes 0-3/10', '0123'),
      put('bytes 4-7/10', '4567'),
      put('bytes */10'),
      put('bytes 6-9/10', '6789'),
    ]);
    expect(waits).toEqual([1000]);
  });

  it('treats a 5xx like an interruption, and resends a chunk Drive did not keep', async () => {
    const sent: Sent[] = [];
    const waits: number[] = [];
    await upload(
      fakeDrive(
        [
          started,
          answer(503),
          answer(308),
          acknowledged(3),
          acknowledged(7),
          answer(200, {}, { id: 'F1' }),
        ],
        sent,
      ),
      digits,
      waits,
    );
    expect(sent.slice(1)).toEqual([
      put('bytes 0-3/10', '0123'),
      put('bytes */10'),
      put('bytes 0-3/10', '0123'),
      put('bytes 4-7/10', '4567'),
      put('bytes 8-9/10', '89'),
    ]);
    expect(waits).toEqual([1000]);
  });

  it('returns the file when the completing response was lost but the upload finished', async () => {
    const sent: Sent[] = [];
    const file = { id: 'F1' };
    const result = await upload(
      fakeDrive(
        [started, acknowledged(3), acknowledged(7), interrupted, answer(200, {}, file)],
        sent,
      ),
    );
    expect(sent.slice(3)).toEqual([put('bytes 8-9/10', '89'), put('bytes */10')]);
    expect(result).toEqual(file);
  });

  it('doubles the wait while the question itself goes unanswered', async () => {
    const waits: number[] = [];
    await upload(
      fakeDrive([
        started,
        interrupted,
        interrupted,
        answer(502),
        acknowledged(9),
        answer(201, {}, { id: 'F1' }),
      ]),
      digits,
      waits,
    );
    expect(waits).toEqual([1000, 2000, 4000]);
  });

  it('fails when the session expired, reporting no file', async () => {
    const sent: Sent[] = [];
    const expired = answer(404, {}, { error: { code: 404, message: 'Upload session not found.' } });
    await expect(
      upload(fakeDrive([started, acknowledged(3), interrupted, expired], sent)),
    ).rejects.toThrow(
      'The upload did not complete: Drive ended the session (HTTP 404: Upload session not found.).',
    );
    expect(sent.at(-1)).toEqual(put('bytes */10'));
  });

  it('fails on any 4xx to a chunk without sending more', async () => {
    const sent: Sent[] = [];
    await expect(upload(fakeDrive([started, answer(403)], sent))).rejects.toThrow(
      'The upload did not complete: Drive ended the session (HTTP 403).',
    );
    expect(sent).toHaveLength(2);
  });

  it('fails after six consecutive attempts without a newly acknowledged byte', async () => {
    const sent: Sent[] = [];
    const waits: number[] = [];
    await expect(
      upload(
        fakeDrive(
          [
            started,
            acknowledged(3),
            interrupted,
            interrupted,
            answer(500),
            interrupted,
            interrupted,
            interrupted,
          ],
          sent,
        ),
        digits,
        waits,
      ),
    ).rejects.toThrow(
      'The upload was not confirmed complete: 6 consecutive attempts got no new bytes ' +
        'acknowledged past byte 4 of 10. Call again to start a new upload.',
    );
    expect(waits).toEqual([1000, 2000, 4000, 8000, 16000]);
    expect(sent).toHaveLength(8);
  });

  it('says the file may exist when the request carrying its end was never answered', async () => {
    const lost = [interrupted, interrupted, interrupted, interrupted, interrupted, interrupted];
    await expect(
      upload(fakeDrive([started, acknowledged(3), acknowledged(7), ...lost])),
    ).rejects.toThrow(
      'The upload was not confirmed complete: 6 consecutive attempts got no new bytes ' +
        'acknowledged past byte 8 of 10. The end of the file was sent, so Drive may hold the ' +
        'finished file; look for it before starting a new upload.',
    );
    // A 308 after the end was sent settles it: Drive holds no finished file.
    await expect(
      upload(
        fakeDrive([
          started,
          acknowledged(3),
          acknowledged(7),
          interrupted,
          acknowledged(7),
          ...lost,
        ]),
      ),
    ).rejects.toThrow(/past byte 8 of 10\. The end of the file was sent/);
    await expect(upload(fakeDrive([started, interrupted, answer(308), ...lost]))).rejects.toThrow(
      /past byte 0 of 10\. Call again to start a new upload\.$/,
    );
  });

  it('propagates an error that carries a response, such as a refused token refresh', async () => {
    const refused = Object.assign(new Error('invalid_grant'), { response: { status: 400 } });
    const waits: number[] = [];
    await expect(
      upload(
        fakeDrive([
          started,
          () => {
            throw refused;
          },
        ]),
        digits,
        waits,
      ),
    ).rejects.toBe(refused);
    expect(waits).toEqual([]);
  });

  it('uploads an empty file with one bodiless request', async () => {
    const empty = join(dir, 'empty.bin');
    await writeFile(empty, '');
    const sent: Sent[] = [];
    const result = await upload(fakeDrive([started, answer(200, {}, { id: 'F0' })], sent), empty);
    expect(sent.slice(1)).toEqual([put('bytes */0')]);
    expect(result).toEqual({ id: 'F0' });
  });

  it('fails when the file shrinks during the upload', async () => {
    const shrinking = join(dir, 'shrinking.txt');
    await writeFile(shrinking, '0123456789');
    const cut = async () => {
      await truncate(shrinking, 6);
      return acknowledged(3);
    };
    await expect(upload(fakeDrive([started, cut]), shrinking)).rejects.toThrow(
      'The upload did not complete: the file ended at byte 6, short of the size the upload ' +
        'started with. It changed during the upload.',
    );
  });

  it('fails on an acknowledgement it cannot read or that passes the end of the file', async () => {
    for (const range of ['bytes=4-7', 'bytes=0-10']) {
      await expect(upload(fakeDrive([started, answer(308, { range })]))).rejects.toThrow(
        `The upload did not complete: Drive acknowledged an unreadable range (${range}).`,
      );
    }
  });

  it('fails when Drive does not start the session', async () => {
    const sent: Sent[] = [];
    const denied = answer(
      403,
      {},
      { error: { message: 'The user does not have sufficient permissions.' } },
    );
    await expect(upload(fakeDrive([denied], sent))).rejects.toThrow(
      'Drive did not start the upload (HTTP 403: The user does not have sufficient permissions.).',
    );
    expect(sent).toHaveLength(1);
  });

  it('sends nothing to a session URI that is missing or not Google over HTTPS', async () => {
    for (const headers of [
      {},
      { location: 'not a url' },
      { location: 'http://www.googleapis.com/upload/drive/v3/files?upload_id=U1' },
      { location: 'https://googleapis.com.example.net/upload?upload_id=U1' },
    ]) {
      const sent: Sent[] = [];
      await expect(upload(fakeDrive([answer(200, headers)], sent))).rejects.toThrow(
        'Drive started the upload without a usable session URI.',
      );
      expect(sent).toHaveLength(1);
    }
  });

  describe('refuses the path before contacting Drive', () => {
    async function refused(path: string, message: RegExp) {
      const sent: Sent[] = [];
      await expect(upload(fakeDrive([], sent), path)).rejects.toThrow(message);
      expect(sent).toEqual([]);
    }

    it('when it names a credential, directly or through a symlink', async () => {
      const token = join(process.env['GOOGLE_MCP_DIR'] ?? '', 'tokens', 'me.json');
      const alias = join(dir, 'alias.json');
      await symlink(token, alias);
      const credentials = /is refused: file paths may not reach the suite's credentials/;
      await refused(token, credentials);
      await refused(alias, credentials);
    });

    it('when it escapes GOOGLE_MCP_FILES_DIR', async () => {
      const allowed = join(dir, 'allowed');
      await mkdir(allowed);
      await symlink(digits, join(allowed, 'link.txt'));
      process.env['GOOGLE_MCP_FILES_DIR'] = allowed;
      try {
        const outside = /is refused: it is outside GOOGLE_MCP_FILES_DIR/;
        await refused(digits, outside);
        await refused(join(allowed, '..', 'digits.txt'), outside);
        await refused(join(allowed, 'link.txt'), outside);
      } finally {
        delete process.env['GOOGLE_MCP_FILES_DIR'];
      }
    });

    it('when it is not a regular file, or does not exist', async () => {
      await refused(dir, /is not a regular file/);
      await refused(join(dir, 'missing.bin'), /ENOENT/);
    });

    // A blocking open of a FIFO waits for a writer, before the regular-file check can run.
    it.skipIf(process.platform === 'win32')(
      'without waiting, when it is a FIFO no writer has opened',
      async () => {
        const fifo = join(dir, 'pipe');
        execFileSync('mkfifo', [fifo]);
        const sent: Sent[] = [];
        const outcome = upload(fakeDrive([], sent), fifo).then(
          () => 'uploaded',
          (error: Error) => error.message,
        );
        try {
          const settled = await Promise.race([outcome, delay(1000, 'pending', { ref: false })]);
          expect(settled).toMatch(/is not a regular file/);
          expect(sent).toEqual([]);
        } finally {
          // Were the open still waiting, a writer lets it finish; with no reader, this is ENXIO.
          const writer = await open(fifo, constants.O_WRONLY | constants.O_NONBLOCK).catch(
            () => undefined,
          );
          await writer?.close();
        }
      },
    );
  });

  it('refuses a client that has no account transport', async () => {
    for (const auth of [undefined, 'api-key']) {
      const drive = { context: { _options: { auth } } } as unknown as drive_v3.Drive;
      await expect(upload(drive)).rejects.toThrow(
        'Resumable uploads need a Drive client authorized for an account.',
      );
    }
  });
});
