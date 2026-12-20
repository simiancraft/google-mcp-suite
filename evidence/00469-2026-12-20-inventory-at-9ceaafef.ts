// Read-only: registry counts, open input objects, and description characters that matter to a
// Markdown table cell, at two checkouts.
// Run: bun run inventory.ts <head checkout> <base checkout>
const [head, base] = process.argv.slice(2);
if (!head || !base) throw new Error('usage: <head checkout> <base checkout>');
async function read(repo: string) {
  const { counts } = await import(`${repo}/src/suite/counts.ts`);
  const { service } = await import(`${repo}/src/sheets/service.ts`);
  const { tools } = await import(`${repo}/src/sheets/tools/registry.ts`);
  const { methods } = await import(`${repo}/src/sheets/methods/registry.ts`);
  const { openInputPaths } = await import(`${repo}/src/lib/testing/surface-pins.ts`);
  const special: Record<string, string[]> = {};
  for (const name of ['gmail', 'calendar', 'drive', 'docs', 'sheets', 'slides']) {
    const t = (await import(`${repo}/src/${name}/tools/registry.ts`)).tools as Record<string, { description: string }>;
    const m = (await import(`${repo}/src/${name}/methods/registry.ts`)).methods as Record<string, { description: string }>;
    special[name] = Object.entries({ ...t, ...m }).filter(([, op]) => /[\n|]/.test(op.description)).map(([n]) => n);
  }
  return {
    counts: counts as Record<string, number>,
    tools: Object.keys(tools),
    methods: Object.keys(methods),
    served: Object.keys(service.operations),
    open: openInputPaths(service.operations) as string[],
    special,
  };
}
const h = await read(head);
const b = await read(base);
console.log('## Marked counts (src/suite/counts.ts), base then head');
for (const key of Object.keys(h.counts)) {
  const delta = (h.counts[key] ?? 0) - (b.counts[key] ?? 0);
  console.log(`${key.padEnd(22)} ${String(b.counts[key]).padStart(4)} ${String(h.counts[key]).padStart(4)}   ${delta === 0 ? '' : `(${delta > 0 ? '+' : ''}${delta})`}`);
}
console.log('\n## Sheets registries');
console.log(`tools registry: base ${JSON.stringify(b.tools)}, head ${JSON.stringify(h.tools)}`);
console.log(`methods registry: base ${b.methods.length}, head ${h.methods.length}; same names in the same order: ${JSON.stringify(b.methods) === JSON.stringify(h.methods)}`);
console.log(`update_spreadsheet in the methods registry at the head: ${h.methods.includes('update_spreadsheet')}`);
console.log(`service operations: base ${b.served.length}, head ${h.served.length}`);
console.log('\n## Open input objects the surface-pin walk reports for the Sheets service');
console.log(`base: ${JSON.stringify(b.open)}`);
console.log(`head: ${JSON.stringify(h.open)}`);
console.log('\n## Operations whose description holds a line break or a pipe, per service, at the head');
for (const [name, names] of Object.entries(h.special)) console.log(`${name}: ${JSON.stringify(names)}`);
