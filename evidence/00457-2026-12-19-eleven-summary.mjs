// usage: node 00457-2026-12-19-eleven-summary.mjs <base-tools-list.json> <head-tools-list.json>
// Prints, for the eleven switched names: occurrences on the wire, source provenance, and the hint quad, base vs head.
import { readFileSync } from 'node:fs';
const ELEVEN = ['get_message','get_draft','send_message','update_draft','update_label','create_filter','list_filters','trash_message','trash_thread','untrash_message','untrash_thread'];
const KEY = 'com.simiancraft.google-mcp/source';
const [base, head] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')));
const hints = (t) => { const a = t.annotations; return `ro=${a.readOnlyHint} destr=${a.destructiveHint} idem=${a.idempotentHint} open=${a.openWorldHint}`; };
const kind = (t) => (JSON.stringify(t._meta[KEY]).includes('/reference/mcp/') ? 'tool' : 'method');
for (const [label, snap] of [['base', base], ['head', head]]) {
  const kinds = snap.tools.map(kind);
  console.log(`${label} ${snap.commit}: ${snap.tools.length} operations on the wire; ${kinds.filter((k) => k === 'tool').length} with an MCP-page source, ${kinds.filter((k) => k === 'method').length} with a REST source; ${new Set(snap.tools.map((t) => t.name)).size} distinct names`);
}
console.log();
for (const name of ELEVEN) {
  for (const [label, snap] of [['base', base], ['head', head]]) {
    const hits = snap.tools.filter((t) => t.name === name);
    for (const t of hits) console.log(`${name} | ${label} | x${hits.length} | ${hints(t)} | ${JSON.stringify(t._meta[KEY])}`);
  }
}
const others = (snap) => JSON.stringify(snap.tools.filter((t) => !ELEVEN.includes(t.name)).sort((a, b) => a.name.localeCompare(b.name)));
console.log(`\nthe other ${base.tools.length - ELEVEN.length} operations byte-identical base vs head (sorted by name): ${others(base) === others(head)}`);
console.log(`names base vs head identical as sets: ${JSON.stringify(base.tools.map((t) => t.name).sort()) === JSON.stringify(head.tools.map((t) => t.name).sort())}`);
