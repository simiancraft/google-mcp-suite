import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { drive_v3 } from '@googleapis/drive';
import { fakeCredentials } from '../../../lib/testing/fake-credentials.js';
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
  dir = await realpath(await mkdtemp(join(tmpdir(), 'drive-export-')));
});
afterEach(async () => {
  delete process.env['GOOGLE_MCP_FILES_DIR'];
  await rm(dir, { recursive: true, force: true });
});

type Call = { params: unknown; options: unknown };

/** A Drive whose `files.export` records each request and answers with `respond()`. */
function fakeDrive(calls: Call[], respond: () => Readable): drive_v3.Drive {
  return {
    files: {
      export: async (params: unknown, options: unknown) => {
        calls.push({ params, options });
        return { data: respond() };
      },
    },
  } as unknown as drive_v3.Drive;
}

const PDF = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x00, 0xff, 0xfe]);

describe('export_file', () => {
  it('requests the export as a stream and saves it, returning the receipt', async () => {
    const calls: Call[] = [];
    const savePath = join(dir, 'nested', 'report.pdf');
    const result = await handler(
      fakeDrive(calls, () => Readable.from([PDF.subarray(0, 5), PDF.subarray(5)])),
      { fileId: 'F1', mimeType: 'application/pdf', savePath },
    );
    expect(calls).toEqual([
      {
        params: { fileId: 'F1', mimeType: 'application/pdf' },
        options: { responseType: 'stream' },
      },
    ]);
    expect(result).toEqual({ path: savePath, mimeType: 'application/pdf', size: PDF.byteLength });
    expect((await readFile(savePath)).equals(PDF)).toBe(true);
    expect(await readdir(join(dir, 'nested'))).toEqual(['report.pdf']);
    expect(() => schema.output.parse(result)).not.toThrow();
    expect(Object.keys(result).sort()).toEqual(['mimeType', 'path', 'size']);
  });

  it('requests the format the caller names', async () => {
    const calls: Call[] = [];
    const savePath = join(dir, 'sheet.csv');
    const result = await handler(
      fakeDrive(calls, () => Readable.from([Buffer.from('a,b\n1,2\n')])),
      { fileId: 'S1', mimeType: 'text/csv', savePath },
    );
    expect(calls[0]?.params).toEqual({ fileId: 'S1', mimeType: 'text/csv' });
    expect(result).toEqual({ path: savePath, mimeType: 'text/csv', size: 8 });
    expect(await readFile(savePath, 'utf8')).toBe('a,b\n1,2\n');
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('returns the resolved path, not the one it was given', async () => {
    await mkdir(join(dir, 'real'));
    await symlink(join(dir, 'real'), join(dir, 'alias'));
    const result = await handler(
      fakeDrive([], () => Readable.from([Buffer.from('x')])),
      { fileId: 'F1', mimeType: 'text/plain', savePath: join(dir, 'alias', 'out.txt') },
    );
    expect(result.path).toBe(join(dir, 'real', 'out.txt'));
    expect(await readFile(join(dir, 'real', 'out.txt'), 'utf8')).toBe('x');
  });

  it('leaves nothing at savePath when the export is interrupted', async () => {
    const savePath = join(dir, 'report.pdf');
    const interrupted = () =>
      Readable.from(
        (async function* () {
          yield PDF.subarray(0, 5);
          throw new Error('socket hang up');
        })(),
      );
    await expect(
      handler(fakeDrive([], interrupted), { fileId: 'F1', mimeType: 'application/pdf', savePath }),
    ).rejects.toThrow(`Saving to ${savePath} failed, and that path is as it was: socket hang up`);
    await expect(lstat(savePath)).rejects.toThrow(/ENOENT/);
    expect(await readdir(dir)).toEqual([]);
  });

  it("writes nothing when Drive refuses the export, as it does past Drive's 10 MB limit", async () => {
    const savePath = join(dir, 'nested', 'report.pdf');
    const refusing = {
      files: {
        export: async () => {
          throw new Error('This file is too large to be exported.');
        },
      },
    } as unknown as drive_v3.Drive;
    await expect(
      handler(refusing, { fileId: 'F1', mimeType: 'application/pdf', savePath }),
    ).rejects.toThrow('This file is too large to be exported.');
    expect(await readdir(dir)).toEqual([]);
  });

  it('refuses a savePath that reaches the credentials, without calling Drive or writing', async () => {
    const calls: Call[] = [];
    const config = process.env['GOOGLE_MCP_DIR'] ?? '';
    const token = join(config, 'tokens', 'me.json');
    const drive = fakeDrive(calls, () => Readable.from([PDF]));
    await expect(
      handler(drive, { fileId: 'F1', mimeType: 'application/pdf', savePath: token }),
    ).rejects.toThrow(/is refused: file paths may not reach the suite's credentials/);
    expect(await readFile(token, 'utf8')).toContain('fake-refresh');

    // An alias: a dangling symlink to a file the write would create there.
    const planted = join(config, 'tokens', 'planted.json');
    const link = join(dir, 'innocent.pdf');
    await symlink(planted, link);
    await expect(
      handler(drive, { fileId: 'F1', mimeType: 'application/pdf', savePath: link }),
    ).rejects.toThrow(/is refused: file paths may not reach the suite's credentials/);
    await expect(lstat(planted)).rejects.toThrow(/ENOENT/);

    // An alias: a symlink to the config directory itself.
    await symlink(config, join(dir, 'cfg'));
    await expect(
      handler(drive, {
        fileId: 'F1',
        mimeType: 'application/pdf',
        savePath: join(dir, 'cfg', 'new.pdf'),
      }),
    ).rejects.toThrow(/is refused: file paths may not reach the suite's credentials/);
    await expect(lstat(join(config, 'new.pdf'))).rejects.toThrow(/ENOENT/);
    expect(calls).toEqual([]);
  });

  it('refuses a savePath that escapes GOOGLE_MCP_FILES_DIR, without calling Drive or writing', async () => {
    const calls: Call[] = [];
    const allowed = join(dir, 'allowed');
    await mkdir(allowed);
    await symlink(dir, join(allowed, 'out'));
    process.env['GOOGLE_MCP_FILES_DIR'] = allowed;
    const drive = fakeDrive(calls, () => Readable.from([PDF]));
    for (const savePath of [
      join(dir, 'escaped.pdf'),
      join(allowed, '..', 'escaped.pdf'),
      join(allowed, 'out', 'escaped.pdf'),
    ]) {
      await expect(
        handler(drive, { fileId: 'F1', mimeType: 'application/pdf', savePath }),
      ).rejects.toThrow(/is refused: it is outside GOOGLE_MCP_FILES_DIR/);
    }
    expect(calls).toEqual([]);
    expect((await readdir(dir)).sort()).toEqual(['allowed']);
    expect(await readdir(allowed)).toEqual(['out']);

    const inside = join(allowed, 'kept.pdf');
    const result = await handler(drive, {
      fileId: 'F1',
      mimeType: 'application/pdf',
      savePath: inside,
    });
    expect(result.path).toBe(inside);
    expect(calls).toHaveLength(1);
  });

  it('requires an absolute savePath, and every input', () => {
    const input = { fileId: 'F1', mimeType: 'application/pdf', savePath: '/tmp/report.pdf' };
    expect(schema.input.safeParse(input).success).toBe(true);
    expect(schema.input.safeParse({ ...input, savePath: 'report.pdf' }).success).toBe(false);
    expect(schema.input.safeParse({ ...input, savePath: '../report.pdf' }).success).toBe(false);
    expect(schema.input.safeParse({ fileId: 'F1', mimeType: 'application/pdf' }).success).toBe(
      false,
    );
    expect(schema.input.safeParse({ fileId: 'F1', savePath: '/tmp/report.pdf' }).success).toBe(
      false,
    );
  });
});
