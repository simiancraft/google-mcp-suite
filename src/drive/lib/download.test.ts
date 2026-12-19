import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { drive_v3 } from '@googleapis/drive';
import { fakeCredentials } from '../../lib/testing/fake-credentials.js';
import { DownloadOperation } from '../entities/DownloadOperation.js';
import { downloadSavePath, settleDownload } from './download.js';
import { savePath } from './save.js';

let restoreCredentials: () => void;
beforeAll(() => {
  restoreCredentials = fakeCredentials('me');
});
afterAll(() => restoreCredentials());

let dir: string;
beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), 'drive-download-')));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const URI = 'https://docs.google.com/spreadsheets/export?id=S1&exportFormat=xlsx';
/** A download URI no error may repeat: its query stands for what a signed address carries. */
const LEAKY = 'https://docs.google.com/spreadsheets/export?id=S1&marker=PRIVATE_TEST';

type Answer = { status: number; headers: Headers; data: Readable };

function answer(body: Readable, type?: string, status = 200): Answer {
  return {
    status,
    headers: new Headers(type === undefined ? {} : { 'content-type': type }),
    data: body,
  };
}

/** A Drive client whose auth transport records each request and answers with `respond()`. */
function fakeDrive(requests: unknown[], respond: () => Answer): drive_v3.Drive {
  const request = async (options: unknown) => {
    requests.push(options);
    return respond();
  };
  return { context: { _options: { auth: { request } } } } as unknown as drive_v3.Drive;
}

/** A finished download operation, as Drive answers one. */
function finished(downloadUri: unknown = URI): drive_v3.Schema$Operation {
  return {
    name: 'OP1',
    done: true,
    metadata: { '@type': 'type.googleapis.com/google.apps.drive.v3.DownloadFileMetadata' },
    response: {
      '@type': 'type.googleapis.com/google.apps.drive.v3.DownloadFileResponse',
      downloadUri,
      partialDownloadAllowed: false,
    },
  };
}

describe('downloadSavePath', () => {
  it('is the shared savePath, and says when it is written', () => {
    expect(downloadSavePath.parse('/tmp/out.mp4')).toBe('/tmp/out.mp4');
    expect(downloadSavePath.safeParse('out.mp4').success).toBe(false);
    expect(downloadSavePath.safeParse('').success).toBe(false);
    expect(downloadSavePath.description).toBe(
      `${savePath.description} Nothing is written while the operation is still in progress, ` +
        'or when it failed.',
    );
  });
});

describe('settleDownload', () => {
  it('reports an operation still in progress, requesting and writing nothing', async () => {
    const requests: unknown[] = [];
    const drive = fakeDrive(requests, () => answer(Readable.from(['never'])));
    const metadata = { '@type': 'type.googleapis.com/google.apps.drive.v3.DownloadFileMetadata' };
    for (const pending of [
      { name: 'OP1', metadata },
      { name: 'OP1', done: false },
      { name: 'OP1', done: null },
    ]) {
      const result = await settleDownload(drive, pending, join(dir, 'out.mp4'));
      expect(result).toEqual({ name: 'OP1', done: false });
      expect(() => DownloadOperation.parse(result)).not.toThrow();
    }
    expect(requests).toEqual([]);
    expect(await readdir(dir)).toEqual([]);
  });

  it("reports a failed operation's error, requesting and writing nothing", async () => {
    const requests: unknown[] = [];
    const drive = fakeDrive(requests, () => answer(Readable.from(['never'])));
    const failed = {
      name: 'OP1',
      done: true,
      error: { code: 9, message: 'The file cannot be downloaded.', details: [{ reason: 'x' }] },
    };
    const result = await settleDownload(drive, failed, join(dir, 'out.mp4'));
    expect(result).toEqual({
      name: 'OP1',
      done: true,
      error: { code: 9, message: 'The file cannot be downloaded.' },
    });
    expect(() => DownloadOperation.parse(result)).not.toThrow();

    // An error with neither field still reports the failure, and a missing name is empty.
    const bare = await settleDownload(drive, { done: true, error: {} }, join(dir, 'out.mp4'));
    expect(bare).toEqual({ name: '', done: true, error: {} });
    expect(() => DownloadOperation.parse(bare)).not.toThrow();

    expect(requests).toEqual([]);
    expect(await readdir(dir)).toEqual([]);
  });

  it('fetches a finished download as the account and returns the receipt', async () => {
    const requests: unknown[] = [];
    const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const drive = fakeDrive(requests, () =>
      answer(Readable.from([Buffer.from('PK\x03\x04')]), type),
    );
    const destination = join(dir, 'nested', 'book.xlsx');
    const result = await settleDownload(drive, finished(), destination);
    expect(requests).toEqual([
      { url: URI, responseType: 'stream', validateStatus: expect.any(Function) },
    ]);
    expect(result).toEqual({
      name: 'OP1',
      done: true,
      file: { path: destination, mimeType: type, size: 4 },
    });
    expect(() => DownloadOperation.parse(result)).not.toThrow();
    expect(await readFile(destination, 'latin1')).toBe('PK\x03\x04');
    expect(await readdir(join(dir, 'nested'))).toEqual(['book.xlsx']);
    // The status is judged here, not by the transport.
    const [sent] = requests as [{ validateStatus: (status: number) => boolean }];
    expect(sent.validateStatus(500)).toBe(true);
  });

  it('records the type the answer declares without its parameters, or octet-stream', async () => {
    const declared = await settleDownload(
      fakeDrive([], () => answer(Readable.from(['a,b\n']), 'text/csv; charset=utf-8')),
      finished(),
      join(dir, 'sheet.csv'),
    );
    expect(declared.file?.mimeType).toBe('text/csv');
    for (const type of [undefined, '', ' ; charset=utf-8']) {
      const unnamed = await settleDownload(
        fakeDrive([], () => answer(Readable.from(['x']), type)),
        finished(),
        join(dir, 'blob.bin'),
      );
      expect(unnamed.file?.mimeType).toBe('application/octet-stream');
    }
  });

  it('accepts a download URI at google.com or googleapis.com, or under them', async () => {
    for (const uri of [
      'https://www.googleapis.com/drive/v3/files/B1?alt=media&source=downloadUrl',
      'https://docs.usercontent.google.com/videos/d/V1/startdownload?exportId=E1',
      'https://google.com/download?id=1',
    ]) {
      const requests: unknown[] = [];
      const result = await settleDownload(
        fakeDrive(requests, () => answer(Readable.from(['x']), 'text/plain')),
        finished(uri),
        join(dir, 'out.txt'),
      );
      expect(requests).toEqual([
        { url: uri, responseType: 'stream', validateStatus: expect.any(Function) },
      ]);
      expect(result.file?.size).toBe(1);
    }
  });

  it("sends the account's token to no URI that is not HTTPS at Google", async () => {
    const requests: unknown[] = [];
    const drive = fakeDrive(requests, () => answer(Readable.from(['never'])));
    for (const uri of [
      'http://docs.google.com/spreadsheets/export?id=S1',
      'https://example.com/export',
      'https://docs.google.com.example.com/export',
      'https://notgoogle.com/export',
      'https://doc-0o-1k-sheets.googleusercontent.com/export/a/b',
      'https://googleapis.com.example/export',
      'not a uri',
      '',
      42,
      null,
    ]) {
      await expect(settleDownload(drive, finished(uri), join(dir, 'out.bin'))).rejects.toThrow(
        'Operation OP1 is done, but its content was not saved; get_operation with that name ' +
          'tries again. Drive reported no usable download URI.',
      );
    }
    // A finished operation with no response, or none that names a URI, has no URI either.
    for (const operation of [
      { name: 'OP1', done: true },
      { name: 'OP1', done: true, response: { partialDownloadAllowed: false } },
    ]) {
      await expect(settleDownload(drive, operation, join(dir, 'out.bin'))).rejects.toThrow(
        'Drive reported no usable download URI.',
      );
    }
    expect(requests).toEqual([]);
    expect(await readdir(dir)).toEqual([]);
  });

  it('fails on any answer but 200, discarding its body and writing nothing', async () => {
    for (const status of [206, 302, 403, 404, 500]) {
      const body = Readable.from(['<html>Sign in</html>']);
      await expect(
        settleDownload(
          fakeDrive([], () => answer(body, 'text/html', status)),
          finished(),
          join(dir, 'out.bin'),
        ),
      ).rejects.toThrow(
        'Operation OP1 is done, but its content was not saved; get_operation with that name ' +
          `tries again. Drive answered the request for the content with HTTP ${status}.`,
      );
      expect(body.destroyed).toBe(true);
    }
    expect(await readdir(dir)).toEqual([]);
  });

  it('names the operation when the content is interrupted, leaving the destination as it was', async () => {
    const destination = join(dir, 'clip.mp4');
    await writeFile(destination, 'earlier');
    const interrupted = (failure: Error) =>
      Readable.from(
        (async function* () {
          yield Buffer.from('partial');
          throw failure;
        })(),
      );
    // Only a bare-word error code is kept of what the transport says.
    for (const [failure, code] of [
      [new Error(`Invalid response body while trying to fetch ${LEAKY}: aborted`), ''],
      [
        Object.assign(new Error(`read ECONNRESET ${LEAKY}`), { code: 'ECONNRESET' }),
        ' (ECONNRESET)',
      ],
      [Object.assign(new Error('aborted'), { code: LEAKY }), ''],
    ] as const) {
      const rejection = await settleDownload(
        fakeDrive([], () => answer(interrupted(failure), 'video/mp4')),
        finished(LEAKY),
        destination,
      ).catch((error: unknown) => error);
      expect(rejection).toBeInstanceOf(Error);
      expect((rejection as Error).message).toBe(
        'Operation OP1 is done, but its content was not saved; get_operation with that name ' +
          `tries again. Saving to ${destination} failed, and that path is as it was: ` +
          `the transfer from Drive stopped before the content ended${code}`,
      );
      expect((rejection as Error).cause).toBeInstanceOf(Error);
    }
    expect(await readFile(destination, 'utf8')).toBe('earlier');
    expect(await readdir(dir)).toEqual(['clip.mp4']);
  });

  it('names the operation, and no URI, when the request fails before any answer', async () => {
    const destination = join(dir, 'out.bin');
    await writeFile(destination, 'earlier');
    for (const [failure, code] of [
      [new Error(`request to ${LEAKY} failed, reason: getaddrinfo ENOTFOUND`), ''],
      [
        Object.assign(new Error(`request to ${LEAKY} failed`), { code: 'ENOTFOUND' }),
        ' (ENOTFOUND)',
      ],
      [Object.assign(new Error('fetch failed'), { code: LEAKY }), ''],
      [Object.assign(new Error('fetch failed'), { code: 404 }), ''],
      [`request to ${LEAKY} failed`, ''],
    ] as const) {
      const requests: unknown[] = [];
      const drive = fakeDrive(requests, () => {
        throw failure;
      });
      const rejection = await settleDownload(drive, finished(LEAKY), destination).catch(
        (error: unknown) => error,
      );
      expect(rejection).toBeInstanceOf(Error);
      const { message } = rejection as Error;
      expect(message).toBe(
        'Operation OP1 is done, but its content was not saved; get_operation with that name ' +
          `tries again. The request for the content failed before Drive answered${code}.`,
      );
      expect(message).not.toContain('https://');
      expect(message).not.toContain('PRIVATE_TEST');
      expect(requests).toHaveLength(1);
    }
    expect(await readFile(destination, 'utf8')).toBe('earlier');
    expect(await readdir(dir)).toEqual(['out.bin']);
  });

  it('reports a write that fails in its own words, and closes the content', async () => {
    await writeFile(join(dir, 'taken'), 'a file, not a directory');
    const body = new Readable({ read() {} });
    body.push('content');
    await expect(
      settleDownload(
        fakeDrive([], () => answer(body, 'video/mp4')),
        finished(),
        join(dir, 'taken', 'clip.mp4'),
      ),
    ).rejects.toThrow(
      /^Operation OP1 is done, but its content was not saved; get_operation with that name tries again\. Saving to .*clip\.mp4 failed, and that path is as it was: E(?:NOTDIR|EXIST)\b/,
    );
    expect(body.destroyed).toBe(true);
    expect(await readdir(dir)).toEqual(['taken']);
  });

  it('needs a client authorized for an account', async () => {
    for (const auth of [undefined, 'an-api-key']) {
      const drive = { context: { _options: { auth } } } as unknown as drive_v3.Drive;
      await expect(settleDownload(drive, finished(), join(dir, 'out.bin'))).rejects.toThrow(
        'Downloads need a Drive client authorized for an account.',
      );
    }
    expect(await readdir(dir)).toEqual([]);
  });
});
