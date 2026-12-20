import { describe, expect, it, spyOn } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import {
  renderCapabilities,
  renderCounts,
  writeCapabilities,
  writeCounts,
} from './capabilities.js';
import { operation } from './operation.js';

const read = operation({
  description: 'Read a thing.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/example/reference/rest/v1/things/read',
  schema: { input: z.object({}), output: z.object({}) },
  handler: async (_client: unknown) => ({}),
});

describe('writeCapabilities', () => {
  it('writes CAPABILITIES.md beside the bootstrap module and logs the count', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'caps-'));
    const errSpy = spyOn(console, 'error').mockImplementation(() => {});
    try {
      const moduleUrl = pathToFileURL(path.join(dir, 'capabilities.ts')).href;
      const groups = [{ kind: 'REST Method' as const, operations: { read } }];
      writeCapabilities(moduleUrl, 'Example capabilities', groups);
      const written = readFileSync(path.join(dir, 'CAPABILITIES.md'), 'utf8');
      expect(written).toBe(renderCapabilities('Example capabilities', groups));
      expect(errSpy).toHaveBeenCalledWith('Wrote CAPABILITIES.md (1 operations)');
    } finally {
      errSpy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

const echo = operation({
  description: 'Uppercase a string.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/example/reference/rest/v1/things/read',
  schema: {
    input: z.strictObject({ text: z.string() }),
    output: z.object({ shouted: z.string() }),
  },
  handler: async (_client: unknown, args: { text: string }) => ({ shouted: args.text }),
});

const danger = operation({
  description: 'Irreversible.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/example/reference/rest/v1/things/delete',
  schema: { input: z.strictObject({ id: z.string() }), output: z.object({ ok: z.boolean() }) },
  handler: async (_client: unknown) => ({ ok: true }),
});

describe('renderCapabilities', () => {
  it('renders a Markdown table, marking only destructive operations', () => {
    const md = renderCapabilities('Test capabilities', [
      { kind: 'MCP Tool', operations: { echo } },
      { kind: 'REST Method', operations: { danger } },
    ]);
    expect(md).toContain('# Test capabilities');
    expect(md).toContain('2 operations across MCP tools and REST methods.');
    expect(md).toContain(
      '| [`echo`](https://developers.google.com/example/reference/rest/v1/things/read) | MCP Tool | Uppercase a string. |',
    );
    expect(md).toContain(
      '| [`danger`](https://developers.google.com/example/reference/rest/v1/things/delete) ⚠️ | REST Method | Irreversible. |',
    );
  });

  it('keeps a multi-line description with pipes in one row, whole', () => {
    const batch = operation({
      ...echo,
      description: 'Applies updates.\n\n- `kind`: `"ROWS"|"COLUMNS"`.\n  - `a` | `b`',
    });
    const md = renderCapabilities('Test capabilities', [
      { kind: 'MCP Tool', operations: { batch } },
      { kind: 'REST Method', operations: { danger } },
    ]);
    const rows = md.split('\n').filter((line) => line.startsWith('| [`'));
    expect(rows).toStrictEqual([
      '| [`batch`](https://developers.google.com/example/reference/rest/v1/things/read) | MCP Tool | Applies updates.<br><br>- `kind`: `"ROWS"\\|"COLUMNS"`.<br>  - `a` \\| `b` |',
      '| [`danger`](https://developers.google.com/example/reference/rest/v1/things/delete) ⚠️ | REST Method | Irreversible. |',
    ]);
    // Every line after the title block is the header, the divider, or a row.
    expect(md.trimEnd().split('\n').slice(6)).toHaveLength(2 + rows.length);
    const cell = (rows[0] as string).split(' | MCP Tool | ')[1]?.slice(0, -2);
    expect(cell?.replaceAll('\\|', '|').replaceAll('<br>', '\n')).toBe(batch.description);
  });

  it('describes a single-source surface without claiming the other source', () => {
    const md = renderCapabilities('Methods-only capabilities', [
      { kind: 'REST Method', operations: { echo, danger } },
    ]);
    expect(md).toContain('2 operations, all REST methods.');
    expect(md).not.toContain('across MCP tools');
  });
});

describe('renderCounts', () => {
  const counts = { 'drive.methods': 40, 'suite.operations': 304 };

  it('rewrites the number before each marker and leaves the rest alone', () => {
    const stale =
      'Ships 1<!-- count:suite.operations --> operations; Drive adds 1039<!-- count:drive.methods --> methods and 18 others.';
    expect(renderCounts(stale, counts)).toBe(
      'Ships 304<!-- count:suite.operations --> operations; Drive adds 40<!-- count:drive.methods --> methods and 18 others.',
    );
  });

  it('returns a current document unchanged, and one without markers as is', () => {
    const current = 'Drive adds 40<!-- count:drive.methods --> methods.';
    expect(renderCounts(current, counts)).toBe(current);
    expect(renderCounts('No counts here.', counts)).toBe('No counts here.');
  });

  it('rejects a key the counts do not hold, including an inherited one', () => {
    expect(() => renderCounts('13<!-- count:drive.tools -->', counts)).toThrow(
      'Unknown count key "drive.tools"',
    );
    expect(() => renderCounts('1<!-- count:constructor -->', counts)).toThrow(
      'Unknown count key "constructor"',
    );
  });

  it('rejects a marker that does not directly follow a number', () => {
    const message = '1 count marker(s) are malformed or do not directly follow a number';
    // A marker that opens a line would start an HTML block and break its paragraph.
    expect(() =>
      renderCounts('Drive adds 40\n<!-- count:drive.methods --> methods.', counts),
    ).toThrow(message);
    expect(() =>
      renderCounts(
        '<!-- count:drive.methods -->40 methods, 40<!-- count:drive.methods -->',
        counts,
      ),
    ).toThrow(message);
    expect(() => renderCounts('40 <!-- count:drive.methods --> methods.', counts)).toThrow(message);
    expect(() => renderCounts('40<!-- count:drive.methods> methods.', counts)).toThrow(message);
  });
});

describe('writeCounts', () => {
  it('rewrites only the stale documents under the root and reports them', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'counts-'));
    const errSpy = spyOn(console, 'error').mockImplementation(() => {});
    try {
      mkdirSync(path.join(root, 'src/drive'), { recursive: true });
      const current = 'Drive: 40<!-- count:drive.methods --> methods.';
      writeFileSync(path.join(root, 'README.md'), current);
      writeFileSync(
        path.join(root, 'src/drive/README.md'),
        'Drive: 39<!-- count:drive.methods --> methods.',
      );
      const documents = ['README.md', 'src/drive/README.md'];
      expect(writeCounts(root, documents, { 'drive.methods': 40 })).toEqual([
        'src/drive/README.md',
      ]);
      expect(readFileSync(path.join(root, 'README.md'), 'utf8')).toBe(current);
      expect(readFileSync(path.join(root, 'src/drive/README.md'), 'utf8')).toBe(current);
      expect(errSpy).toHaveBeenCalledWith('Wrote operation counts (1 of 2 documents changed)');
    } finally {
      errSpy.mockRestore();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
