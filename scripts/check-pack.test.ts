import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

test('the package check exits unsuccessfully and names a prohibited file', () => {
  const cwd = mkdtempSync(join(import.meta.dir, 'pack-'));
  const check = () =>
    Bun.spawnSync([process.execPath, join(import.meta.dir, 'check-pack.ts')], { cwd });
  try {
    writeFileSync(
      join(cwd, 'package.json'),
      JSON.stringify({ name: 'pack-example', version: '1.0.0' }),
    );
    expect(check().exitCode).toBe(0);
    writeFileSync(join(cwd, 'example.test.js'), '');
    const result = check();
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain('Prohibited package path: example.test.js');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
