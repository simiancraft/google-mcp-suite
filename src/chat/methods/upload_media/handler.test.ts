import { afterAll, beforeAll, describe, expect, it, spyOn } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { constants } from 'node:fs';
import { mkdtemp, open, readdir, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { setTimeout as delay } from 'node:timers/promises';
import type { chat_v1 } from '@googleapis/chat';
import { MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { fakeCredentials } from '../../../lib/testing/fake-credentials.js';
import { MAX_MEDIA_BYTES } from '../../lib/limits.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

// Upload paths are checked against the config directory; point it at a
// throwaway one so the check never stats a real ~/.google-mcp.
let restoreCredentials: () => void;
beforeAll(() => {
  restoreCredentials = fakeCredentials('me');
});
afterAll(() => restoreCredentials());

type Upload = chat_v1.Params$Resource$Media$Upload;

function fakeChat(data: object, captured: { params?: Upload }): chat_v1.Chat {
  return {
    media: {
      upload: async (params: Upload) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as chat_v1.Chat;
}

/** The file handle calls a path upload can make, as a spy sees them. */
type Handle = {
  stat: () => Promise<{ size: number }>;
  read: (
    buffer: Buffer,
    offset: number,
    length: number,
    position: null,
  ) => Promise<{ bytesRead: number }>;
  readFile: () => Promise<Buffer>;
};

/** The prototype every file handle shares, where a spy reaches the handler's own handle. */
async function handlePrototype(path: string): Promise<Handle> {
  const probe = await open(path);
  try {
    return Object.getPrototypeOf(probe);
  } finally {
    await probe.close();
  }
}

/** Runs `change` after the handler's size check has its answer and before the handler sees it. */
function afterSizeCheck(handle: Handle, change: (size: number) => Promise<void>) {
  const statOnce = handle.stat;
  return spyOn(handle, 'stat').mockImplementation(async function (this: Handle) {
    const stats = await statOnce.call(this);
    await change(stats.size);
    return stats;
  });
}

describe('upload_media', () => {
  it('uploads base64 bytes with exact parameters and projects the reference', async () => {
    const captured: { params?: Upload } = {};
    const chat = fakeChat(
      {
        attachmentDataRef: { resourceName: 'media/1', attachmentUploadToken: 'token-1' },
        unprojected: 'dropped',
      },
      captured,
    );
    const result = await handler(
      chat,
      schema.input.parse({
        parent: 'spaces/AAA',
        filename: 'hello.txt',
        mimeType: 'text/plain',
        base64Content: Buffer.from('hello').toString('base64'),
      }),
    );
    const body = captured.params?.media?.body;
    expect(captured.params).toEqual({
      parent: 'spaces/AAA',
      requestBody: { filename: 'hello.txt' },
      media: { mimeType: 'text/plain', body },
    });
    expect((await buffer(body)).toString()).toBe('hello');
    expect(result).toEqual({
      attachmentDataRef: { resourceName: 'media/1', attachmentUploadToken: 'token-1' },
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('defaults the media type and normalizes absent or null reference fields', async () => {
    const base64Content = Buffer.from('x').toString('base64');
    const args = schema.input.parse({ parent: 'spaces/AAA', filename: 'x.bin', base64Content });
    for (const [data, expected] of [
      [{}, {}],
      [{ attachmentDataRef: null }, {}],
      [
        { attachmentDataRef: { resourceName: null, attachmentUploadToken: null } },
        { attachmentDataRef: {} },
      ],
    ] as const) {
      const captured: { params?: Upload } = {};
      const result = await handler(fakeChat(data, captured), args);
      expect(captured.params?.media?.mimeType).toBe('application/octet-stream');
      expect(JSON.parse(JSON.stringify(result))).toEqual(expected);
      expect(() => schema.output.parse(result)).not.toThrow();
    }
  });

  it('enforces the decoded base64 cap before calling Chat, allowing the boundary', async () => {
    const captured: { params?: Upload } = {};
    const chat = fakeChat({}, captured);
    const target = { parent: 'spaces/AAA', filename: 'big.bin' };
    await handler(chat, {
      ...target,
      base64Content: Buffer.alloc(MAX_DOWNLOAD_BYTES).toString('base64'),
    });
    expect((await buffer(captured.params?.media?.body)).length).toBe(MAX_DOWNLOAD_BYTES);
    delete captured.params;
    await expect(
      handler(chat, {
        ...target,
        base64Content: Buffer.alloc(MAX_DOWNLOAD_BYTES + 1).toString('base64'),
      }),
    ).rejects.toThrow(
      'Attachment content is 26214401 bytes; this server caps base64 uploads at 26214400 bytes (25 MiB).',
    );
    expect(captured.params).toBeUndefined();
  });

  it('uploads a file by path up to the Chat limit and rejects a larger one locally', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'chat-upload-'));
    const path = join(dir, 'report.pdf');
    const captured: { params?: Upload } = {};
    const chat = fakeChat({ attachmentDataRef: { attachmentUploadToken: 'token-2' } }, captured);
    try {
      const header = Buffer.from('%PDF-1.7');
      await writeFile(path, header);
      await truncate(path, MAX_MEDIA_BYTES);
      const args = schema.input.parse({
        parent: 'spaces/AAA',
        filename: 'report.pdf',
        mimeType: 'application/pdf',
        path,
      });
      const result = await handler(chat, args);
      const body = captured.params?.media?.body;
      expect(captured.params).toEqual({
        parent: 'spaces/AAA',
        requestBody: { filename: 'report.pdf' },
        media: { mimeType: 'application/pdf', body },
      });
      const bytes = await buffer(body);
      expect(bytes.length).toBe(MAX_MEDIA_BYTES);
      expect(bytes.subarray(0, header.length)).toEqual(header);
      expect(schema.output.parse(result)).toEqual({
        attachmentDataRef: { attachmentUploadToken: 'token-2' },
      });
      delete captured.params;
      await truncate(path, MAX_MEDIA_BYTES + 1);
      await expect(handler(chat, args)).rejects.toThrow(
        'Attachment file is 209715201 bytes; this server caps attachment file uploads at 209715200 bytes (200 MiB).',
      );
      expect(captured.params).toBeUndefined();
      // Upload reads only: the directory holds the source file and nothing else.
      expect(await readdir(dir)).toEqual(['report.pdf']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  // The size check alone is no bound: the file here is empty when it is
  // checked and 256 MiB by the time it is read.
  it('stops reading one byte past the limit when the file grows after the size check', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'chat-upload-grow-'));
    const path = join(dir, 'growing.bin');
    await writeFile(path, '');
    const handle = await handlePrototype(path);
    let sizeAtCheck: number | undefined;
    const stat = afterSizeCheck(handle, async (size) => {
      sizeAtCheck = size;
      await truncate(path, 256 * 1024 * 1024);
    });
    const read = spyOn(handle, 'read');
    const readFile = spyOn(handle, 'readFile');
    const captured: { params?: Upload } = {};
    try {
      await expect(
        handler(fakeChat({}, captured), { parent: 'spaces/AAA', filename: 'growing.bin', path }),
      ).rejects.toThrow(
        `Attachment file ${path} grew past 209715200 bytes (200 MiB) while it was read; ` +
          'this server caps attachment file uploads at that size.',
      );
      expect(sizeAtCheck).toBe(0);
      const reads = await Promise.all(
        read.mock.results.map((result) => result.value as ReturnType<Handle['read']>),
      );
      expect(reads.reduce((sum, { bytesRead }) => sum + bytesRead, 0)).toBe(MAX_MEDIA_BYTES + 1);
      expect(read.mock.calls.reduce((sum, [, , length]) => sum + length, 0)).toBe(
        MAX_MEDIA_BYTES + 1,
      );
      expect(readFile).not.toHaveBeenCalled();
      expect(captured.params).toBeUndefined();
    } finally {
      stat.mockRestore();
      read.mockRestore();
      readFile.mockRestore();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('uploads what a file holds when it grows after the size check but stays within the limit', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'chat-upload-grow-within-'));
    const path = join(dir, 'growing.txt');
    await writeFile(path, '');
    const stat = afterSizeCheck(await handlePrototype(path), () => writeFile(path, 'arrived late'));
    const captured: { params?: Upload } = {};
    try {
      await handler(fakeChat({}, captured), {
        parent: 'spaces/AAA',
        filename: 'growing.txt',
        path,
      });
      expect((await buffer(captured.params?.media?.body)).toString()).toBe('arrived late');
    } finally {
      stat.mockRestore();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('keeps a zero-byte file on the media upload path', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'chat-upload-empty-'));
    const path = join(dir, 'empty.txt');
    const captured: { params?: Upload } = {};
    try {
      await writeFile(path, '');
      await handler(fakeChat({}, captured), { parent: 'spaces/AAA', filename: 'empty.txt', path });
      expect((await buffer(captured.params?.media?.body)).length).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('refuses a directory, a credential path, and a path outside GOOGLE_MCP_FILES_DIR before calling Chat', async () => {
    const captured: { params?: Upload } = {};
    const chat = fakeChat({}, captured);
    const target = { parent: 'spaces/AAA', filename: 'f.bin' };
    const dir = await mkdtemp(join(tmpdir(), 'chat-upload-refuse-'));
    const token = join(process.env['GOOGLE_MCP_DIR'] ?? '', 'tokens', 'me.json');
    try {
      await expect(handler(chat, { ...target, path: dir })).rejects.toThrow(
        `Attachment path ${dir} is not a regular file.`,
      );
      await expect(handler(chat, { ...target, path: token })).rejects.toThrow(
        /is refused: file paths may not reach the suite's credentials/,
      );
      process.env['GOOGLE_MCP_FILES_DIR'] = dir;
      await expect(handler(chat, { ...target, path: import.meta.path })).rejects.toThrow(
        /is refused: it is outside GOOGLE_MCP_FILES_DIR/,
      );
      expect(captured.params).toBeUndefined();
    } finally {
      delete process.env['GOOGLE_MCP_FILES_DIR'];
      await rm(dir, { recursive: true, force: true });
    }
  });

  // A blocking open of a FIFO waits for a writer, before the regular-file check can run.
  it.skipIf(process.platform === 'win32')(
    'refuses a FIFO no writer has opened, without waiting',
    async () => {
      const dir = await mkdtemp(join(tmpdir(), 'chat-upload-fifo-'));
      const fifo = join(dir, 'pipe');
      execFileSync('mkfifo', [fifo]);
      const captured: { params?: Upload } = {};
      const outcome = handler(fakeChat({}, captured), {
        parent: 'spaces/AAA',
        filename: 'pipe.bin',
        path: fifo,
      }).then(
        () => 'uploaded',
        (error: Error) => error.message,
      );
      try {
        const settled = await Promise.race([outcome, delay(1000, 'pending', { ref: false })]);
        expect(settled).toBe(`Attachment path ${fifo} is not a regular file.`);
        expect(captured.params).toBeUndefined();
      } finally {
        // Were the open still waiting, a writer lets it finish; with no reader, this is ENXIO.
        const writer = await open(fifo, constants.O_WRONLY | constants.O_NONBLOCK).catch(
          () => undefined,
        );
        await writer?.close();
        await rm(dir, { recursive: true, force: true });
      }
    },
  );

  it('requires a space parent, a filename, a bare MIME type, and exactly one absolute or base64 source', async () => {
    const valid = { parent: 'spaces/AAA', filename: 'a.txt', base64Content: 'YQ==' };
    expect(schema.input.safeParse(valid).success).toBe(true);
    for (const input of [
      { ...valid, parent: 'spaces/AAA/messages/1' },
      { ...valid, filename: '' },
      { ...valid, mimeType: 'text/plain; charset=utf-8' },
      { ...valid, base64Content: 'not base64!' },
      { ...valid, path: import.meta.path },
      { parent: 'spaces/AAA', filename: 'a.txt' },
      { parent: 'spaces/AAA', filename: 'a.txt', path: 'relative.txt' },
      { ...valid, extra: true },
    ]) {
      expect(schema.input.safeParse(input).success).toBe(false);
    }
    // The handler holds the same rule for a caller that skips the schema.
    await expect(
      handler(fakeChat({}, {}), { parent: 'spaces/AAA', filename: 'a.txt' }),
    ).rejects.toThrow('Supply exactly one of base64Content or path.');
  });
});
