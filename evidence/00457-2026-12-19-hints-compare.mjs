// usage: node 00457-2026-12-19-hints-compare.mjs <ga-text-dir> <head-tools-list.json>
// Compares each GA page's "Tool Annotations" line with the annotations the head server lists on the wire.
import { readFileSync } from 'node:fs';
const ELEVEN = ['get_message','get_draft','send_message','update_draft','update_label','create_filter','list_filters','trash_message','trash_thread','untrash_message','untrash_thread'];
const [dir, headFile] = process.argv.slice(2);
const head = JSON.parse(readFileSync(headFile, 'utf8'));
let allMatch = true;
for (const name of ELEVEN) {
  const line = readFileSync(`${dir}/${name}.txt`, 'utf8').split('\n').find((l) => l.startsWith('Destructive Hint:'));
  const page = Object.fromEntries(line.split('|').map((s) => s.trim()).filter(Boolean).map((s) => { const [k, v] = s.split(':').map((x) => x.trim()); return [k, v === '✅']; }));
  const a = head.tools.find((t) => t.name === name).annotations;
  const wire = { 'Destructive Hint': a.destructiveHint, 'Idempotent Hint': a.idempotentHint, 'Read Only Hint': a.readOnlyHint, 'Open World Hint': a.openWorldHint };
  const match = Object.keys(page).length === 4 && Object.keys(wire).every((k) => page[k] === wire[k]);
  allMatch &&= match;
  console.log(`${match ? 'MATCH   ' : 'MISMATCH'} ${name.padEnd(16)} page: ${line}   wire: destr=${a.destructiveHint} idem=${a.idempotentHint} ro=${a.readOnlyHint} open=${a.openWorldHint}`);
}
console.log(`\nall eleven match: ${allMatch}`);
