import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { chmod, link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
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

  it('follows dangling symlinks, absolute, relative, or chained, and refuses those into the config directory', async () => {
    const work = path.join(root, 'work');
    await symlink(path.join(root, 'cfg', 'tokens', 'planted.json'), path.join(work, 'absolute'));
    await symlink(path.join('..', 'cfg', 'tokens', 'planted.json'), path.join(work, 'relative'));
    await symlink('hop', path.join(work, 'chained'));
    await symlink(path.join('..', 'cfg', 'host.env'), path.join(work, 'hop'));
    await symlink(path.join('..', 'cfg', 'fresh'), path.join(work, 'dir'));
    for (const planted of [
      path.join(work, 'absolute'),
      path.join(work, 'relative'),
      path.join(work, 'chained'),
      path.join(work, 'dir', 'x.json'),
    ]) {
      await expect(permittedFilePath(planted, config)).rejects.toThrow(
        `${planted} is refused: file paths may not reach the suite's credentials (${config.dir}).`,
      );
    }
  });

  it('returns the file a dangling symlink names, which is the file a write creates', async () => {
    await symlink(path.join('inbox', 'new.bin'), path.join(root, 'work', 'alias'));
    expect(await permittedFilePath(path.join(root, 'work', 'alias'), config)).toBe(
      path.join(root, 'work', 'inbox', 'new.bin'),
    );
  });

  it('follows up to 40 symlinks and fails with ELOOP past that or on a cycle', async () => {
    const work = path.join(root, 'work');
    // link-0 -> link-1 -> ... -> link-39 -> cfg/tokens/planted.json: 40 links.
    for (let i = 0; i < 40; i++) {
      const next = i === 39 ? path.join(root, 'cfg', 'tokens', 'planted.json') : `link-${i + 1}`;
      await symlink(next, path.join(work, `link-${i}`));
    }
    await expect(permittedFilePath(path.join(work, 'link-0'), config)).rejects.toThrow(
      /credentials/,
    );
    await symlink('link-0', path.join(work, 'link-extra'));
    await expect(permittedFilePath(path.join(work, 'link-extra'), config)).rejects.toThrow(/ELOOP/);

    // A cycle that passes through the config directory.
    await symlink(path.join('..', 'cfg', 'tokens', 'cycle-b'), path.join(work, 'cycle-a'));
    await symlink(
      path.join('..', '..', 'work', 'cycle-a'),
      path.join(root, 'cfg', 'tokens', 'cycle-b'),
    );
    await expect(permittedFilePath(path.join(work, 'cycle-a'), config)).rejects.toThrow(/ELOOP/);
    await expect(permittedFilePath(path.join(work, 'cycle-a', 'me.json'), config)).rejects.toThrow(
      /ELOOP/,
    );
  });

  it('refuses a hard link to any file in the config directory by device and inode', async () => {
    await writeFile(path.join(root, 'cfg', 'host.env'), 'X=1');
    await writeFile(path.join(root, 'cfg', 'accounts.json'), '[]');
    await writeFile(path.join(root, 'cfg', 'tokens', '.auth.lock'), '1');
    for (const file of [
      path.join('tokens', 'me.json'),
      'host.env',
      'accounts.json',
      path.join('tokens', '.auth.lock'),
      'client_secret.json',
    ]) {
      const copy = path.join(root, 'work', `copy-${path.basename(file)}`);
      await link(path.join(root, 'cfg', file), copy);
      await expect(permittedFilePath(copy, config)).rejects.toThrow(
        `${copy} is refused: file paths may not reach the suite's credentials (${config.dir}).`,
      );
    }
  });

  it('walks the config directory without following its symlinks or visiting a file twice', async () => {
    const cfg = path.join(root, 'cfg');
    await symlink(cfg, path.join(cfg, 'self'));
    await symlink(path.join(root, 'work'), path.join(cfg, 'out'));
    await link(path.join(cfg, 'tokens', 'me.json'), path.join(cfg, 'tokens', 'backup.json'));
    // `cfg/out` points at work/, but work/ is not part of the config directory.
    const report = path.join(root, 'work', 'report.pdf');
    expect(await permittedFilePath(report, config)).toBe(report);
    const copy = path.join(root, 'work', 'copy.json');
    await link(path.join(cfg, 'tokens', 'backup.json'), copy);
    await expect(permittedFilePath(copy, config)).rejects.toThrow(/credentials/);
  });

  it.skipIf(process.getuid?.() === 0)(
    'fails closed when part of the config directory cannot be read',
    async () => {
      const locked = path.join(root, 'cfg', 'locked');
      await mkdir(locked);
      await chmod(locked, 0o000);
      try {
        await expect(
          permittedFilePath(path.join(root, 'work', 'report.pdf'), config),
        ).rejects.toThrow(/EACCES/);
      } finally {
        await chmod(locked, 0o700);
      }
    },
  );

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

    it('refuses dangling symlinks, absolute, relative, or chained, that leave it', async () => {
      const files = confined(path.join(root, 'work'));
      const work = path.join(root, 'work');
      await symlink(path.join(root, 'outside', 'a.txt'), path.join(work, 'absolute'));
      await symlink(path.join('..', 'outside', 'a.txt'), path.join(work, 'relative'));
      await symlink('hop', path.join(work, 'chained'));
      await symlink(path.join('..', 'outside', 'b.txt'), path.join(work, 'hop'));
      for (const name of ['absolute', 'relative', 'chained']) {
        const leaving = path.join(work, name);
        await expect(permittedFilePath(leaving, files)).rejects.toThrow(
          `${leaving} is refused: it is outside GOOGLE_MCP_FILES_DIR (${work}).`,
        );
      }
      await symlink('cycle-b', path.join(work, 'cycle-a'));
      await symlink('cycle-a', path.join(work, 'cycle-b'));
      await expect(permittedFilePath(path.join(work, 'cycle-a'), files)).rejects.toThrow(/ELOOP/);
    });

    it('refuses a hard link inside it to a file in the config directory', async () => {
      const files = confined(path.join(root, 'work'));
      await writeFile(path.join(root, 'cfg', 'host.env'), 'X=1');
      for (const file of [path.join('tokens', 'me.json'), 'host.env']) {
        const copy = path.join(root, 'work', `hl-${path.basename(file)}`);
        await link(path.join(root, 'cfg', file), copy);
        await expect(permittedFilePath(copy, files)).rejects.toThrow(/credentials/);
      }
    });

    it('still refuses the credentials when the directory contains them', async () => {
      const files = confined(root);
      await expect(
        permittedFilePath(path.join(root, 'cfg', 'tokens', 'me.json'), files),
      ).rejects.toThrow(/credentials/);
      const report = path.join(root, 'work', 'report.pdf');
      expect(await permittedFilePath(report, files)).toBe(report);
    });

    it('resolves the directory through a symlink', async () => {
      await symlink(path.join(root, 'work'), path.join(root, 'work-link'));
      const files = confined(path.join(root, 'work-link'));
      const report = path.join(root, 'work', 'report.pdf');
      expect(await permittedFilePath(report, files)).toBe(report);
    });

    it('refuses every path while the directory is a file', async () => {
      const report = path.join(root, 'work', 'report.pdf');
      const files = confined(report);
      await expect(permittedFilePath(report, files)).rejects.toThrow(
        `${report} is refused: GOOGLE_MCP_FILES_DIR (${report}) is not a directory.`,
      );
    });

    it('reports an error other than a missing directory as that error', async () => {
      const report = path.join(root, 'work', 'report.pdf');
      const files = confined(path.join(report, 'files'));
      await expect(permittedFilePath(report, files)).rejects.toThrow(/ENOTDIR/);
    });

    it.skipIf(process.getuid?.() === 0)(
      'reports a directory it may not search as EACCES, not as missing',
      async () => {
        const locked = path.join(root, 'locked');
        await mkdir(locked);
        await chmod(locked, 0o000);
        try {
          const report = path.join(root, 'work', 'report.pdf');
          const files = confined(path.join(locked, 'files'));
          await expect(permittedFilePath(report, files)).rejects.toThrow(/EACCES/);
        } finally {
          await chmod(locked, 0o700);
        }
      },
    );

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
