// Reads the two live transcripts of #413 (one per build) and reports, without calling anything:
// 1. whether the rules that name none of the three chip fields (cases C, E, and F) read back the
//    same at the base and at the head, member for member;
// 2. how each build answered the three chip cases (A, B, and D);
// 3. each build's tally.
// usage: node transcript-compare.mjs <base-transcript> <head-transcript>
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const [, , baseFile, headFile] = process.argv;
const load = (file) => readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const base = load(baseFile);
const head = load(headFile);
const commit = (t) => t.find(([, kind]) => kind === 'build')[2].commit;
console.log(`base transcript: build ${commit(base)}, ${base.length} lines`);
console.log(`head transcript: build ${commit(head)}, ${head.length} lines`);

let failed = 0;
const check = (name, cond) => {
  if (!cond) failed++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}`);
};

console.log('\n===== rules that name none of the three fields: cells read back, base against head =====');
for (const label of ['read C after set (ONE_OF_LIST, no chip field)', 'read E after set (BOOLEAN)', 'read F after set (NUMBER_BETWEEN)']) {
  const cells = (t) => t.find(([, kind]) => kind === label)?.[2].cells;
  const b = cells(base);
  const h = cells(head);
  check(`${label}: present in both transcripts`, Array.isArray(b) && Array.isArray(h));
  check(`${label}: the five cells are deep-equal at the base and at the head`, isDeepStrictEqual(b, h));
  console.log(`     base ${JSON.stringify(b?.[1])}`);
  console.log(`     head ${JSON.stringify(h?.[1])}`);
}

console.log('\n===== the chip cases: how each build answered set_data_validation =====');
const sets = (t) =>
  t.filter(([, kind, p]) => kind.startsWith('call set_data_validation') && p.input?.range?.startColumnIndex <= 3 && [0, 1, 3].includes(p.input.range.startColumnIndex));
for (const [name, t] of [['base', base], ['head', head]]) {
  for (const [, kind, p] of sets(t)) {
    const col = 'ABCD'[p.input.range.startColumnIndex];
    console.log(`${name} case ${col}: ${kind.includes('isError') ? `refused: ${JSON.stringify(p.error)}` : 'accepted'}`);
  }
}
const refusedAtBase = sets(base).every(([, kind, p]) => kind.includes('isError') && /Unrecognized key/.test(p.error));
const acceptedAtHead = sets(head).every(([, kind]) => !kind.includes('isError'));
check('base: all three chip cases are refused as unrecognized keys', sets(base).length === 3 && refusedAtBase);
check('head: all three chip cases are accepted', sets(head).length === 3 && acceptedAtHead);

console.log('\n===== tallies =====');
for (const [name, t] of [['base', base], ['head', head]]) {
  console.log(`${name}: ${JSON.stringify(t.find(([, kind]) => kind === 'tally')[2])}`);
  console.log(`${name} failed checks: ${JSON.stringify(t.filter(([, kind]) => kind === 'check FAIL').map(([, , p]) => `${p.group}: ${p.name}`))}`);
}
console.log(`\n${failed === 0 ? 'all comparisons ok' : `${failed} comparison(s) FAILED`}`);
process.exit(failed === 0 ? 0 : 1);
