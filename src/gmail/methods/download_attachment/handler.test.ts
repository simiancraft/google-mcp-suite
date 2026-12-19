import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { lstat, mkdtemp, readFile, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { gmail_v1 } from '@googleapis/gmail';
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

function fakeGmail(
  size = 12,
  calls: unknown[] = [],
  during: () => Promise<void> = async () => {},
): gmail_v1.Gmail {
  return {
    users: {
      messages: {
        attachments: {
          get: async (params: unknown) => {
            calls.push(params);
            await during();
            return { data: { size, data: Buffer.from('hello').toString('base64url') } };
          },
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
}

describe('download_attachment', () => {
  it('returns the attachment id, size, and data', async () => {
    const result = await handler(fakeGmail(), {
      messageId: 'M1',
      attachmentId: 'A1',
    });
    expect(result.attachmentId).toBe('A1');
    expect(result.size).toBe(12);
    expect(Buffer.from(result.data ?? '', 'base64url').toString('utf8')).toBe('hello');
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('refuses an attachment over the 25 MiB ceiling', async () => {
    await expect(
      handler(fakeGmail(26 * 1024 * 1024), { messageId: 'M1', attachmentId: 'A1' }),
    ).rejects.toThrow(/caps base64 transfers/);
  });

  it('writes bytes to savePath, creates parent dirs, and omits data', async () => {
    const dir = join(tmpdir(), `dl-attach-${process.pid}-${Math.random().toString(36).slice(2)}`);
    const dest = join(dir, 'nested', 'hello.bin');
    try {
      const result = await handler(fakeGmail(), {
        messageId: 'M1',
        attachmentId: 'A1',
        savePath: dest,
      });
      expect(result.path).toBe(await realpath(dest));
      expect(result.data).toBeUndefined();
      expect(result.size).toBe(5); // decoded 'hello' is 5 bytes
      expect(await readFile(dest, 'utf8')).toBe('hello');
      expect(() => schema.output.parse(result)).not.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('refuses a savePath inside the config directory without calling Gmail', async () => {
    const calls: unknown[] = [];
    const token = join(process.env['GOOGLE_MCP_DIR'] ?? '', 'tokens', 'me.json');
    await expect(
      handler(fakeGmail(12, calls), { messageId: 'M1', attachmentId: 'A1', savePath: token }),
    ).rejects.toThrow(/is refused: file paths may not reach the suite's credentials/);
    expect(calls).toEqual([]);
    expect(await readFile(token, 'utf8')).toContain('fake-refresh');
  });

  it('refuses a savePath that is a dangling symlink into the config directory', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dl-attach-link-'));
    const planted = join(process.env['GOOGLE_MCP_DIR'] ?? '', 'tokens', 'planted.json');
    const link = join(dir, 'innocent.bin');
    await symlink(planted, link);
    const calls: unknown[] = [];
    try {
      await expect(
        handler(fakeGmail(12, calls), { messageId: 'M1', attachmentId: 'A1', savePath: link }),
      ).rejects.toThrow(/is refused: file paths may not reach the suite's credentials/);
      expect(calls).toEqual([]);
      await expect(lstat(planted)).rejects.toThrow(/ENOENT/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('fails rather than write through a symlink placed at the checked path after the check', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dl-attach-swap-'));
    const dest = join(dir, 'out.bin');
    const elsewhere = join(dir, 'elsewhere.bin');
    // The fake Gmail call runs after the check and before the write.
    const swap = () => symlink(elsewhere, dest);
    try {
      await expect(
        handler(fakeGmail(12, [], swap), { messageId: 'M1', attachmentId: 'A1', savePath: dest }),
      ).rejects.toThrow(/ELOOP/);
      await expect(lstat(elsewhere)).rejects.toThrow(/ENOENT/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('requires an absolute savePath', () => {
    expect(
      schema.input.safeParse({ messageId: 'M1', attachmentId: 'A1', savePath: 'rel/out.bin' })
        .success,
    ).toBe(false);
  });
});
