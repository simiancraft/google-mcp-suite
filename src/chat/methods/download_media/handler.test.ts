import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { lstat, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { chat_v1 } from '@googleapis/chat';
import { MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { fakeCredentials } from '../../../lib/testing/fake-credentials.js';
import { MAX_MEDIA_BYTES } from '../../lib/limits.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

// savePath is checked against the config directory; point it at a throwaway
// one so the check never stats a real ~/.google-mcp.
let restoreCredentials: () => void;
beforeAll(() => {
  restoreCredentials = fakeCredentials('me');
});
afterAll(() => restoreCredentials());

/** A chunk that only claims a size, so a cap test allocates nothing. */
const sized = (length: number) => ({ length }) as unknown as Buffer;

function fakeChat(
  body: Readable,
  calls: unknown[] = [],
  during: () => Promise<unknown> = async () => {},
): chat_v1.Chat {
  return {
    media: {
      download: async (params: unknown, options: unknown) => {
        calls.push({ params, options });
        await during();
        return { data: body };
      },
    },
  } as unknown as chat_v1.Chat;
}

const chunks = () => Readable.from([Buffer.from('hel'), Buffer.from('lo')]);

describe('download_media', () => {
  it('requests the media as a stream and returns its size and base64 bytes', async () => {
    const calls: unknown[] = [];
    const result = await handler(fakeChat(chunks(), calls), { resourceName: 'media/1' });
    expect(calls).toEqual([
      { params: { resourceName: 'media/1', alt: 'media' }, options: { responseType: 'stream' } },
    ]);
    expect(result).toEqual({
      resourceName: 'media/1',
      size: 5,
      data: Buffer.from('hello').toString('base64'),
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('returns an empty media body as zero bytes', async () => {
    const result = await handler(fakeChat(Readable.from([])), { resourceName: 'media/0' });
    expect(result).toEqual({ resourceName: 'media/0', size: 0, data: '' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('refuses inline media at the first chunk past the 25 MiB ceiling and stops reading', async () => {
    const body = Readable.from([sized(MAX_DOWNLOAD_BYTES), sized(1), sized(1)]);
    await expect(handler(fakeChat(body), { resourceName: 'media/big' })).rejects.toThrow(
      'Media is 26214401 bytes; this server caps base64 downloads at 26214400 bytes (25 MiB).',
    );
    expect(body.destroyed).toBe(true);
  });

  it('streams bytes to savePath, creates parent dirs, replaces a file, and omits data', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'chat-download-'));
    const dest = join(dir, 'nested', 'hello.bin');
    try {
      const args = { resourceName: 'media/1', savePath: dest };
      const first = await handler(fakeChat(Readable.from([Buffer.from('a longer file')])), args);
      expect(first).toEqual({ resourceName: 'media/1', size: 13, path: await realpath(dest) });
      expect(await readFile(dest, 'utf8')).toBe('a longer file');
      const second = await handler(fakeChat(chunks()), args);
      expect(second).toEqual({ resourceName: 'media/1', size: 5, path: await realpath(dest) });
      expect(await readFile(dest, 'utf8')).toBe('hello');
      expect(() => schema.output.parse(second)).not.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('removes the partial file when a saved download passes the 200 MiB ceiling', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'chat-download-cap-'));
    const dest = join(dir, 'big.bin');
    const body = Readable.from([Buffer.from('partial'), sized(MAX_MEDIA_BYTES)]);
    try {
      await writeFile(dest, 'previous content');
      await expect(
        handler(fakeChat(body), { resourceName: 'media/big', savePath: dest }),
      ).rejects.toThrow(
        'Media is 209715207 bytes; this server caps file downloads at 209715200 bytes (200 MiB).',
      );
      await expect(lstat(dest)).rejects.toThrow(/ENOENT/);
      expect(body.destroyed).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('removes the partial file when the response fails mid-stream', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'chat-download-fail-'));
    const dest = join(dir, 'broken.bin');
    const body = Readable.from(
      (async function* () {
        yield Buffer.from('partial');
        throw new Error('socket hang up');
      })(),
    );
    try {
      await expect(
        handler(fakeChat(body), { resourceName: 'media/1', savePath: dest }),
      ).rejects.toThrow('socket hang up');
      await expect(lstat(dest)).rejects.toThrow(/ENOENT/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('leaves the disk untouched when Chat rejects the request', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'chat-download-denied-'));
    const dest = join(dir, 'nested', 'denied.bin');
    const denied = () => Promise.reject(new Error('The caller does not have permission'));
    try {
      await expect(
        handler(fakeChat(chunks(), [], denied), { resourceName: 'media/1', savePath: dest }),
      ).rejects.toThrow('The caller does not have permission');
      await expect(lstat(join(dir, 'nested'))).rejects.toThrow(/ENOENT/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('refuses a savePath inside the config directory without calling Chat', async () => {
    const calls: unknown[] = [];
    const token = join(process.env['GOOGLE_MCP_DIR'] ?? '', 'tokens', 'me.json');
    await expect(
      handler(fakeChat(chunks(), calls), { resourceName: 'media/1', savePath: token }),
    ).rejects.toThrow(/is refused: file paths may not reach the suite's credentials/);
    expect(calls).toEqual([]);
    expect(await readFile(token, 'utf8')).toContain('fake-refresh');
  });

  it('fails rather than write through a symlink placed at the checked path after the check', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'chat-download-swap-'));
    const dest = join(dir, 'out.bin');
    const elsewhere = join(dir, 'elsewhere.bin');
    const body = chunks();
    // The fake Chat call runs after the check and before the open.
    const swap = () => symlink(elsewhere, dest);
    try {
      await expect(
        handler(fakeChat(body, [], swap), { resourceName: 'media/1', savePath: dest }),
      ).rejects.toThrow(/ELOOP/);
      await expect(lstat(elsewhere)).rejects.toThrow(/ENOENT/);
      // The unread response is released, and the planted link is not followed or removed.
      expect(body.destroyed).toBe(true);
      expect((await lstat(dest)).isSymbolicLink()).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('requires a resource name and an absolute savePath', () => {
    expect(schema.input.safeParse({ resourceName: 'media/1' }).success).toBe(true);
    for (const input of [
      {},
      { resourceName: '' },
      { resourceName: 'media/1', savePath: 'rel/out.bin' },
      { resourceName: 'media/1', extra: true },
    ]) {
      expect(schema.input.safeParse(input).success).toBe(false);
    }
  });
});
