import { z } from 'zod';

const packResult = z.tuple([
  z.object({
    files: z.array(z.object({ path: z.string() })).min(1),
    unpackedSize: z.int().nonnegative(),
  }),
]);

const maxFiles = 6800;
const maxBytes = 11_900_000;
const prohibitedDirectory =
  /(?:^|\/)(?:src|tests?|testing|__tests__|fixtures?|__fixtures__|coverage|\.github)(?:\/|$)/i;
const prohibitedFile = /(?:^|\/)tsconfig(?:\.[^/]*)?\.json$|\.(?:test|spec)\./i;

export function checkPacklist(result: Record<string, unknown> | unknown[]): string[] {
  // npm 12 keys results by package name. Earlier versions return an array.
  const [{ files, unpackedSize }] = packResult.parse(Object.values(result));
  const errors = files
    .filter(({ path }) => prohibitedDirectory.test(path) || prohibitedFile.test(path))
    .map(({ path }) => `Prohibited package path: ${path}`);
  if (files.length > maxFiles) {
    errors.push(`${files.length} files exceed the limit of ${maxFiles}`);
  }
  if (unpackedSize > maxBytes) {
    errors.push(`${unpackedSize} unpacked bytes exceed the limit of ${maxBytes}`);
  }
  return errors;
}
