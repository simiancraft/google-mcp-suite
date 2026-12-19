// Dump the tools/list payload the Sheets server would serve, one operation per key,
// with stable key order. Usage: bun dump-tools-list.ts <repo-root> > out.json
const [root] = process.argv.slice(2);
const { toolDefinitions } = await import(`${root}/src/lib/server.ts`);
const { service } = await import(`${root}/src/sheets/service.ts`);
const sort = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sort)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sort(x)]))
  : v;
const defs = toolDefinitions(service.operations).sort((a: any, b: any) => a.name.localeCompare(b.name));
console.log(JSON.stringify(sort(Object.fromEntries(defs.map((d: any) => [d.name, d]))), null, 2));
