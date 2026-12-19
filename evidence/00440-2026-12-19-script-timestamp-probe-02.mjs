// Prints how the built read-state library reads timestamps. Run from the checkout root after
// `bun run build`: node <this script>. For each string: requestedInstant(t), or the refusal.
// Then precedesReadState(requestedInstant(a), { lastReadTime: b }), or the refusal.
// No client and no network are involved; these are pure functions.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const lib = await import(pathToFileURL(path.resolve('dist/chat/lib/read-state.js')).href);
const attempt = (run) => { try { return JSON.stringify(run()); } catch (error) { return `refused: ${error.message}`; } };
const section = (title) => console.log(`\n# ${title}`);

section('Form (unchanged behavior)');
for (const t of ['2026-03-04T05:06:07Z', '2026-03-04T05:06:07z', '2026-03-04t05:06:07Z', '2016-12-31T23:59:60Z', '2026-03-04T24:00:00Z', '2026-03-04T05:06:07-00:00', '2026-03-04T05:06:07+24:00', '2026-03-04T05:06:07.1234567890Z', '2026-03-04 05:06:07Z', '1969-12-31T23:59:59.5Z', '1970-01-01T05:30:00+05:30', '2024-02-29T00:00:00Z', '2023-02-29T00:00:00Z', ' 2026-03-04T05:06:07Z', '2026-03-04T05:06:07Z\n', '2026-03-04T05:06:07.Z', '2026-03-04T05:06:07+0530'])
  console.log(`${JSON.stringify(t)}  ->  ${attempt(() => lib.requestedInstant(t))}`);

section('The Timestamp range: 0001-01-01T00:00:00Z (-62135596800 s) through 9999-12-31T23:59:59.999999999Z (253402300799 s)');
for (const t of [
  '0001-01-01T00:00:00Z', '0001-01-01T00:00:00.000000001Z', '0001-01-01T05:30:00+05:30', '0001-01-01T00:00:00+00:01', '0001-01-01T00:00:00+01:00', '0001-01-01T00:00:00-01:00',
  '0000-12-31T23:59:59.999999999Z', '0000-12-31T23:59:59Z', '0000-01-01T00:00:00Z', '0000-12-31T23:59:59-23:59', '0000-12-31T00:00:00-23:59',
  '9999-12-31T23:59:59Z', '9999-12-31T23:59:59.999999999Z', '9999-12-31T18:29:59-05:30', '9999-12-31T23:59:00-00:01', '9999-12-31T23:59:59-00:01', '9999-12-31T23:59:59-01:00', '9999-12-31T23:59:59+01:00',
])
  console.log(`${JSON.stringify(t)}  ->  ${attempt(() => lib.requestedInstant(t))}`);

section('Comparison: does the requested instant precede the current read state');
for (const [a, b] of [
  ['1969-12-31T23:59:59.5Z', '1969-12-31T23:59:59.6Z'], ['1969-12-31T23:59:59.6Z', '1969-12-31T23:59:59.5Z'],
  ['2026-03-04T05:06:07.1Z', '2026-03-04T05:06:07.100000000Z'], ['2026-03-04T05:06:07Z', '2026-03-04T05:06:07.000Z'],
  ['9999-12-31T23:59:59Z', '9999-12-31T23:59:59.999999999Z'], ['0001-01-01T00:00:00Z', '9999-12-31T23:59:59.999999999Z'],
  ['0001-01-01T00:00:00Z', '0001-01-01T00:00:00Z'], ['9999-12-31T23:59:59.999999999Z', '0001-01-01T00:00:00Z'],
])
  console.log(`${a} precedes ${b}  ->  ${attempt(() => lib.precedesReadState(lib.requestedInstant(a), { lastReadTime: b }))}`);

section('A current read state the library cannot use (in-range request 2026-03-04T05:06:07Z)');
for (const b of [undefined, null, '', 'not a time', '0001-01-01T00:00:00+01:00', '9999-12-31T23:59:59-01:00', '0000-12-31T23:59:59-23:59', '0000-01-01T00:00:00Z'])
  console.log(`current ${JSON.stringify(b)}  ->  ${attempt(() => lib.precedesReadState(lib.requestedInstant('2026-03-04T05:06:07Z'), { lastReadTime: b }))}`);

section('The bounds, computed by the runtime');
console.log(`Date.parse('0001-01-01T00:00:00Z') / 1000  ->  ${Date.parse('0001-01-01T00:00:00Z') / 1000}`);
console.log(`Date.parse('9999-12-31T23:59:59Z') / 1000  ->  ${Date.parse('9999-12-31T23:59:59Z') / 1000}`);
