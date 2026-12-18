import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { type Config, loadConfig } from './config.js';
import { permittedFilePath } from './files.js';

let root: string;
let config: Config;

beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'google-mcp-files-')));
  await mkdir(path.join(root, 'cfg', 'tokens'), { recursive: true });
  await writeFile(path.join(root, 'cfg', 'client_secret.json'), '{}');
  await writeFile(path.join(root, 'cfg', 'tokens', 'me.json'), '{}');
  await mkdir(path.join(root, 'work'));
  await writeFile(path.join(root, 'work', 'report.pdf'), 'pdf');
  config = loadConfig({ GOOGLE_MCP_DIR: path.join(root, 'cfg') });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('permittedFilePath', () => {
  it('returns an ordinary path outside the credentials, existing or not', async () => {
    const report = path.join(root, 'work', 'report.pdf');
    expect(await permittedFilePath(report, config)).toBe(report);
    const fresh = path.join(root, 'work', 'new', 'deeper', 'out.bin');
    expect(await permittedFilePath(fresh, config)).toBe(fresh);
  });

  it('refuses the config directory, everything in it, and a path not yet created there', async () => {
    for (const target of [
      path.join(root, 'cfg'),
      path.join(root, 'cfg', 'tokens', 'me.json'),
      path.join(root, 'cfg', 'client_secret.json'),
      path.join(root, 'cfg', 'host.env'),
      path.join(root, 'cfg', 'tokens', 'new', 'x.json'),
    ]) {
      await expect(permittedFilePath(target, config)).rejects.toThrow(
        `${target} is refused: file paths may not reach the suite's credentials (${config.dir}).`,
      );
    }
  });

  it('refuses traversal and symlinks that resolve into the config directory', async () => {
    const traversal = path.join(root, 'work', '..', 'cfg', 'tokens', 'me.json');
    await expect(permittedFilePath(traversal, config)).rejects.toThrow(/is refused/);

    await symlink(path.join(root, 'cfg', 'tokens'), path.join(root, 'work', 'innocent'));
    const viaDir = path.join(root, 'work', 'innocent', 'me.json');
    await expect(permittedFilePath(viaDir, config)).rejects.toThrow(/is refused/);
    const viaDirNew = path.join(root, 'work', 'innocent', 'planted.json');
    await expect(permittedFilePath(viaDirNew, config)).rejects.toThrow(/is refused/);

    await symlink(path.join(root, 'cfg', 'tokens', 'me.json'), path.join(root, 'work', 'me.txt'));
    await expect(permittedFilePath(path.join(root, 'work', 'me.txt'), config)).rejects.toThrow(
      /is refused/,
    );
  });

  it('refuses a hard link to a credential file by device and inode', async () => {
    const copy = path.join(root, 'work', 'copy.json');
    await link(path.join(root, 'cfg', 'client_secret.json'), copy);
    await expect(permittedFilePath(copy, config)).rejects.toThrow(/is refused/);
  });

  it('refuses a client secret and a token override that live outside the config directory', async () => {
    const secret = path.join(root, 'secrets', 'client.json');
    const token = path.join(root, 'secrets', 'token.json');
    await mkdir(path.dirname(secret));
    await writeFile(secret, '{}');
    const outside = loadConfig({
      GOOGLE_MCP_DIR: path.join(root, 'cfg'),
      GOOGLE_MCP_CLIENT_SECRET: secret,
      GOOGLE_MCP_TOKEN: token,
    });
    await expect(permittedFilePath(secret, outside)).rejects.toThrow(`(${secret})`);
    // The override need not exist yet: writing it would plant a token.
    await expect(permittedFilePath(token, outside)).rejects.toThrow(`(${token})`);
    expect(await permittedFilePath(path.join(root, 'secrets', 'other.json'), outside)).toBe(
      path.join(root, 'secrets', 'other.json'),
    );
  });

  it('refuses paths inside a config directory that does not exist yet', async () => {
    const absent = loadConfig({ GOOGLE_MCP_DIR: path.join(root, 'absent') });
    await expect(
      permittedFilePath(path.join(root, 'absent', 'tokens', 'me.json'), absent),
    ).rejects.toThrow(/is refused/);
  });

  it('propagates errors other than a missing path', async () => {
    const underFile = path.join(root, 'work', 'report.pdf', 'child.bin');
    await expect(permittedFilePath(underFile, config)).rejects.toThrow(/ENOTDIR/);
  });

  describe('with GOOGLE_MCP_FILES_DIR', () => {
    function confined(dir: string): Config {
      return loadConfig({ GOOGLE_MCP_DIR: path.join(root, 'cfg'), GOOGLE_MCP_FILES_DIR: dir });
    }

    it('permits paths inside the directory, existing or not', async () => {
      const files = confined(path.join(root, 'work'));
      const report = path.join(root, 'work', 'report.pdf');
      expect(await permittedFilePath(report, files)).toBe(report);
      const fresh = path.join(root, 'work', 'inbox', 'a.bin');
      expect(await permittedFilePath(fresh, files)).toBe(fresh);
    });

    it('refuses paths outside it, including through a symlink that leaves it', async () => {
      const files = confined(path.join(root, 'work'));
      await mkdir(path.join(root, 'elsewhere'));
      const outside = path.join(root, 'elsewhere', 'a.bin');
      await expect(permittedFilePath(outside, files)).rejects.toThrow(
        `${outside} is refused: it is outside GOOGLE_MCP_FILES_DIR (${path.join(root, 'work')}).`,
      );
      await symlink(path.join(root, 'elsewhere'), path.join(root, 'work', 'exit'));
      await expect(
        permittedFilePath(path.join(root, 'work', 'exit', 'a.bin'), files),
      ).rejects.toThrow(/outside GOOGLE_MCP_FILES_DIR/);
      // A sibling whose name starts with the directory's name is not inside it.
      await mkdir(path.join(root, 'workshop'));
      await expect(permittedFilePath(path.join(root, 'workshop', 'a.bin'), files)).rejects.toThrow(
        /outside GOOGLE_MCP_FILES_DIR/,
      );
    });

    it('still refuses the credentials when the directory contains them', async () => {
      const files = confined(root);
      await expect(
        permittedFilePath(path.join(root, 'cfg', 'tokens', 'me.json'), files),
      ).rejects.toThrow(/credentials/);
      const report = path.join(root, 'work', 'report.pdf');
      expect(await permittedFilePath(report, files)).toBe(report);
    });

    it('refuses every path while the directory does not exist', async () => {
      const missing = path.join(root, 'not-mounted');
      const files = confined(missing);
      const report = path.join(root, 'work', 'report.pdf');
      await expect(permittedFilePath(report, files)).rejects.toThrow(
        `${report} is refused: GOOGLE_MCP_FILES_DIR (${missing}) does not exist.`,
      );
    });
  });
});
