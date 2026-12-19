import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { fakeCredentials } from '../../lib/testing/fake-credentials.js';
import { SavedFile } from '../entities/SavedFile.js';
import { saveContent, saveDestination, savePath } from './save.js';

// Destinations are checked against the config directory; point it at a
// throwaway one so the check never stats a real ~/.google-mcp.
let restoreCredentials: () => void;
beforeAll(() => {
  restoreCredentials = fakeCredentials('me');
});
afterAll(() => restoreCredentials());

let dir: string;
beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), 'drive-save-')));
});
afterEach(async () => {
  delete process.env['GOOGLE_MCP_FILES_DIR'];
  await rm(dir, { recursive: true, force: true });
});

/** A stream of the given chunks that then fails, as a dropped connection does. */
function interrupted(...chunks: string[]): Readable {
  return Readable.from(
    (async function* () {
      for (const chunk of chunks) yield Buffer.from(chunk);
      throw new Error('socket hang up');
    })(),
  );
}

describe('savePath', () => {
  it('accepts an absolute path', () => {
    expect(savePath.parse('/tmp/out.pdf')).toBe('/tmp/out.pdf');
  });

  it('rejects a relative or empty path', () => {
    expect(savePath.safeParse('out.pdf').success).toBe(false);
    expect(savePath.safeParse('./nested/out.pdf').success).toBe(false);
    expect(savePath.safeParse('').success).toBe(false);
  });
});

describe('saveDestination', () => {
  it('returns the path with symlinks resolved, for a file that does not exist yet', async () => {
    await mkdir(join(dir, 'real'));
    await symlink(join(dir, 'real'), join(dir, 'alias'));
    expect(await saveDestination(join(dir, 'alias', 'out.pdf'))).toBe(join(dir, 'real', 'out.pdf'));
  });

  it('returns an existing file, which the content will replace', async () => {
    const existing = join(dir, 'out.pdf');
    await writeFile(existing, 'old');
    expect(await saveDestination(existing)).toBe(existing);
  });

  it("refuses the suite's credentials, by name or through a symlink", async () => {
    const config = process.env['GOOGLE_MCP_DIR'] ?? '';
    await expect(saveDestination(join(config, 'tokens', 'me.json'))).rejects.toThrow(
      /is refused: file paths may not reach the suite's credentials/,
    );
    const link = join(dir, 'innocent.pdf');
    await symlink(join(config, 'tokens', 'planted.json'), link);
    await expect(saveDestination(link)).rejects.toThrow(
      /is refused: file paths may not reach the suite's credentials/,
    );
  });

  it('refuses a path outside GOOGLE_MCP_FILES_DIR, however it leaves', async () => {
    const allowed = join(dir, 'allowed');
    await mkdir(allowed);
    await symlink(dir, join(allowed, 'out'));
    process.env['GOOGLE_MCP_FILES_DIR'] = allowed;
    await expect(saveDestination(join(dir, 'elsewhere.pdf'))).rejects.toThrow(
      /is refused: it is outside GOOGLE_MCP_FILES_DIR/,
    );
    await expect(saveDestination(join(allowed, '..', 'elsewhere.pdf'))).rejects.toThrow(
      /is refused: it is outside GOOGLE_MCP_FILES_DIR/,
    );
    await expect(saveDestination(join(allowed, 'out', 'elsewhere.pdf'))).rejects.toThrow(
      /is refused: it is outside GOOGLE_MCP_FILES_DIR/,
    );
    expect(await saveDestination(join(allowed, 'inside.pdf'))).toBe(join(allowed, 'inside.pdf'));
  });

  it('refuses a directory, GOOGLE_MCP_FILES_DIR itself included', async () => {
    process.env['GOOGLE_MCP_FILES_DIR'] = dir;
    await expect(saveDestination(dir)).rejects.toThrow(
      `${dir} is refused: it is a directory, and savePath must name a file.`,
    );
    await mkdir(join(dir, 'nested'));
    await expect(saveDestination(join(dir, 'nested'))).rejects.toThrow(/it is a directory/);
  });
});

describe('saveContent', () => {
  it('writes every chunk, creates parent directories, and returns the receipt', async () => {
    const destination = join(dir, 'nested', 'deeper', 'out.csv');
    const result = await saveContent(
      destination,
      Readable.from([Buffer.from('a,b\n'), Buffer.from('1,2\n'), Buffer.from('3,4\n')]),
      'text/csv',
    );
    expect(result).toEqual({ path: destination, mimeType: 'text/csv', size: 12 });
    expect(await readFile(destination, 'utf8')).toBe('a,b\n1,2\n3,4\n');
    expect(await readdir(join(dir, 'nested', 'deeper'))).toEqual(['out.csv']);
    expect(() => SavedFile.parse(result)).not.toThrow();
  });

  it('saves bytes that are not text exactly', async () => {
    const bytes = Buffer.from(Array.from({ length: 70_000 }, (_, i) => i % 256));
    const destination = join(dir, 'out.bin');
    const result = await saveContent(
      destination,
      Readable.from([bytes.subarray(0, 65_536), bytes.subarray(65_536)]),
      'application/pdf',
    );
    expect(result.size).toBe(70_000);
    expect((await readFile(destination)).equals(bytes)).toBe(true);
  });

  it('saves empty content as an empty file', async () => {
    const destination = join(dir, 'empty.txt');
    const result = await saveContent(destination, Readable.from([]), 'text/plain');
    expect(result).toEqual({ path: destination, mimeType: 'text/plain', size: 0 });
    expect(await readFile(destination, 'utf8')).toBe('');
  });

  it('replaces a file already at the destination', async () => {
    const destination = join(dir, 'out.txt');
    await writeFile(destination, 'old content, longer than the new');
    const result = await saveContent(
      destination,
      Readable.from([Buffer.from('new')]),
      'text/plain',
    );
    expect(result.size).toBe(3);
    expect(await readFile(destination, 'utf8')).toBe('new');
    expect(await readdir(dir)).toEqual(['out.txt']);
  });

  it('leaves nothing at the destination when the stream is interrupted', async () => {
    const destination = join(dir, 'out.txt');
    const failure = await saveContent(destination, interrupted('par', 'tial'), 'text/plain').catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe(
      `Saving to ${destination} failed, and that path is as it was: socket hang up`,
    );
    expect(((failure as Error).cause as Error).message).toBe('socket hang up');
    await expect(lstat(destination)).rejects.toThrow(/ENOENT/);
    expect(await readdir(dir)).toEqual([]);
  });

  it('keeps the file already at the destination when the stream is interrupted', async () => {
    const destination = join(dir, 'out.txt');
    await writeFile(destination, 'old');
    await expect(saveContent(destination, interrupted('par'), 'text/plain')).rejects.toThrow(
      'socket hang up',
    );
    expect(await readFile(destination, 'utf8')).toBe('old');
    expect(await readdir(dir)).toEqual(['out.txt']);
  });

  it('replaces a symlink placed at the destination after the check, without writing through it', async () => {
    const destination = await saveDestination(join(dir, 'out.txt'));
    const elsewhere = join(dir, 'elsewhere.txt');
    await symlink(elsewhere, destination);
    expect(await readlink(destination)).toBe(elsewhere);
    await saveContent(destination, Readable.from([Buffer.from('new')]), 'text/plain');
    expect((await lstat(destination)).isSymbolicLink()).toBe(false);
    expect(await readFile(destination, 'utf8')).toBe('new');
    await expect(lstat(elsewhere)).rejects.toThrow(/ENOENT/);
  });

  it('removes the new file when it cannot be renamed over the destination', async () => {
    const destination = join(dir, 'out.txt');
    // A directory appears at the destination after the check.
    await mkdir(destination);
    await expect(
      saveContent(destination, Readable.from([Buffer.from('new')]), 'text/plain'),
    ).rejects.toThrow(`Saving to ${destination} failed, and that path is as it was: `);
    expect(await readdir(dir)).toEqual(['out.txt']);
    expect(await readdir(destination)).toEqual([]);
  });

  it('rejects, without an unheard error, when the stream fails while the directory is made', async () => {
    const destination = join(dir, 'out.txt');
    await writeFile(destination, 'old');
    // A connection that drops before the first byte: the failure arrives while
    // `mkdir` is pending, before anything is piped.
    const content = new PassThrough();
    process.nextTick(() => content.destroy(new Error('socket hang up')));
    const failure = await saveContent(destination, content, 'text/plain').catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe(
      `Saving to ${destination} failed, and that path is as it was: socket hang up`,
    );
    expect(((failure as Error).cause as Error).message).toBe('socket hang up');
    expect(await readFile(destination, 'utf8')).toBe('old');
    expect(await readdir(dir)).toEqual(['out.txt']);
  });

  it('closes the stream when the parent directory cannot be created', async () => {
    await writeFile(join(dir, 'file'), 'not a directory');
    const content = Readable.from([Buffer.from('new')]);
    await expect(saveContent(join(dir, 'file', 'out.txt'), content, 'text/plain')).rejects.toThrow(
      /failed, and that path is as it was: /,
    );
    expect(content.destroyed).toBe(true);
    expect(await readdir(dir)).toEqual(['file']);
  });
});
