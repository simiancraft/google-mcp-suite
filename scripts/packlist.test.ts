import { expect, test } from 'bun:test';
import { checkPacklist } from './packlist.js';

test('accepts a package at both limits and rejects either overage', () => {
  const files = Array(4400).fill({ path: 'dist/suite/index.d.ts.map' });
  const result = { 'google-mcp-suite': { files, unpackedSize: 6500000 } };
  expect(checkPacklist(result)).toEqual([]);
  expect(checkPacklist([{ files, unpackedSize: 6500001 }])).toEqual([
    '6500001 unpacked bytes exceed the limit of 6500000',
  ]);
  files.push({ path: 'README.md' });
  expect(checkPacklist([{ files, unpackedSize: 1 }])).toEqual([
    '4401 files exceed the limit of 4400',
  ]);
});

test('reports every prohibited package path', () => {
  const paths = [
    'src/index.ts',
    'dist/foo/handler.test.js.map',
    'dist/lib/testing/client.js',
    'tests/example.js',
    'dist/__tests__/example.js',
    'fixtures/example.json',
    'coverage/lcov.info',
    '.github/workflows/ci.yml',
    'tsconfig.json',
    'dist/tsconfig.build.json',
  ];
  const files = paths.map((path) => ({ path }));
  expect(checkPacklist([{ files, unpackedSize: 1 }])).toEqual(
    paths.map((path) => `Prohibited package path: ${path}`),
  );
});

test('rejects incomplete npm output', () => {
  expect(() => checkPacklist([{ files: [{ path: 'package.json' }] }])).toThrow();
});
