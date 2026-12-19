// Shows that the tests for list_calendar_entries discriminate.
// Part 1 runs the head's handler.test.ts against the base's source (the state before the change).
// Part 2 applies one source mutation at a time to a checkout of the head, runs the same test
// file, and restores the file. A mutation no test catches is then given to `bun run typecheck`.
//
// usage: node red-green.mjs <base checkout> <head checkout>
// Both checkouts are disposable worktrees with dependencies installed; each is left clean.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [base, head] = process.argv.slice(2);
const dir = 'src/calendar/methods/list_calendar_entries';
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const env = process.env;
const runTests = (cwd) => {
  const r = spawnSync('bun', ['test', `${dir}/handler.test.ts`], { cwd, env, encoding: 'utf8' });
  const text = `${r.stdout}${r.stderr}`;
  return {
    exit: r.status,
    pass: Number(/^\s*(\d+) pass/m.exec(text)?.[1] ?? 0),
    fail: Number(/^\s*(\d+) fail/m.exec(text)?.[1] ?? 0),
    failed: [...text.matchAll(/^\(fail\) (.+?)(?: \[[\d.]+ms\])?$/gm)].map((m) => m[1]),
  };
};
const report = (label, r) => {
  console.log(`\n## ${label}`);
  console.log(`exit ${r.exit}; ${r.pass} pass, ${r.fail} fail`);
  for (const name of r.failed) console.log(`  (fail) ${name}`);
};

console.log(`base checkout: ${git(base, 'rev-parse', 'HEAD')}`);
console.log(`head checkout: ${git(head, 'rev-parse', 'HEAD')}`);
console.log(`bun: ${execFileSync('bun', ['--version'], { encoding: 'utf8' }).trim()}`);

// Part 1: the head's tests on the base's source.
writeFileSync(path.join(base, dir, 'handler.test.ts'), readFileSync(path.join(head, dir, 'handler.test.ts')));
report("Part 1. head's handler.test.ts on the base's handler.ts and schema.ts", runTests(base));
git(base, 'checkout', '--', dir);

// Part 2: mutations of the head's source.
report('Part 2. head, unmutated (control)', runTests(head));
const R = (name) => `.refine((args) => args.syncToken === undefined || args.${name}`;
const mutations = [
  ['handler.ts', 'handler stops returning nextSyncToken', '    nextSyncToken: data.nextSyncToken ?? undefined,\n', ''],
  ['handler.ts', 'handler drops syncToken from the request',
    'calendar.calendarList.list(forGoogle(args))', 'calendar.calendarList.list(forGoogle({ ...args, syncToken: undefined }))'],
  ['handler.ts', 'handler stops carrying the deleted flag', '      deleted: entry.deleted ?? undefined,\n', ''],
  ['schema.ts', 'minAccessRole rule removed', `${R('minAccessRole')} === undefined`, '.refine(() => true'],
  ['schema.ts', 'showOwnOrganizationOnly rule removed', `${R('showOwnOrganizationOnly')} === undefined`, '.refine(() => true'],
  ['schema.ts', 'showOwnOrganizationOnly rule weakened to reject only true',
    `${R('showOwnOrganizationOnly')} === undefined`, `${R('showOwnOrganizationOnly')} !== true`],
  ['schema.ts', 'showDeleted rule removed', `${R('showDeleted')} !== false`, '.refine(() => true'],
  ['schema.ts', 'showHidden rule removed', `${R('showHidden')} !== false`, '.refine(() => true'],
  ['schema.ts', 'showDeleted rule tightened to reject true as well', `${R('showDeleted')} !== false`, `${R('showDeleted')} === undefined`],
  ['schema.ts', 'showHidden rule tightened to reject true as well', `${R('showHidden')} !== false`, `${R('showHidden')} === undefined`],
  ['schema.ts', 'showDeleted rule applied to reads without syncToken', `${R('showDeleted')} !== false`, '.refine((args) => args.showDeleted !== false'],
  ['schema.ts', 'showOwnOrganizationOnly rule applied to reads without syncToken',
    `${R('showOwnOrganizationOnly')} === undefined`, '.refine((args) => args.showOwnOrganizationOnly === undefined'],
  ['schema.ts', 'minAccessRole issue reported on the wrong field', "path: ['minAccessRole']", "path: ['syncToken']"],
  ['schema.ts', 'syncToken input removed', /      syncToken: z\n        \.string\(\)\n        \.optional\(\)\n        \.describe\(\n[^\n]+\n        \),\n/, ''],
  ['schema.ts', 'nextSyncToken output removed (z.object strips the unknown key)',
    /    nextSyncToken: z\n      \.string\(\)\n      \.optional\(\)\n      \.describe\([^\n]+\),\n/, ''],
];
let survived = 0;
let byTypecheck = 0;
for (const [file, label, find, replace] of mutations) {
  const target = path.join(head, dir, file);
  const original = readFileSync(target, 'utf8');
  const mutated = original.replace(find, replace);
  if (mutated === original) throw new Error(`mutation did not apply: ${label}`);
  writeFileSync(target, mutated);
  const r = runTests(head);
  report(`mutation in ${file}: ${label}`, r);
  if (r.fail === 0) {
    // The tests missed it; ask the type checker, which the CI job also runs.
    const tsc = spawnSync('bun', ['run', 'typecheck'], { cwd: head, env, encoding: 'utf8' });
    const errors = `${tsc.stdout}${tsc.stderr}`.split('\n').filter((line) => line.includes('error TS'));
    console.log(`  no test caught this mutation; bun run typecheck exit ${tsc.status}`);
    for (const line of errors) console.log(`  ${line}`);
    if (tsc.status === 0) survived += 1;
    else byTypecheck += 1;
  }
  writeFileSync(target, original);
}
console.log(
  `\n${mutations.length} mutations: ${mutations.length - survived - byTypecheck} caught by the tests, ${byTypecheck} missed by the tests and caught by typecheck, ${survived} survived both`,
);
console.log(`base checkout clean: ${git(base, 'status', '--porcelain') === ''}`);
console.log(`head checkout clean: ${git(head, 'status', '--porcelain') === ''}`);
