// <repo> is the checkout root at 5e9457a8710dcc84e42cb22fce99b0a848194d5d; <scratch> holds served-<service>.json, each fetched with:
//   curl -sS -X POST https://<service>mcp.googleapis.com/mcp/v1 -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' --data '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' -o <scratch>/served-<service>.json
// for service in gmail calendar drive docs sheets slides tasks chat. Run with: bun run <this file> from <repo>.
// Read-only comparison of the suite's tool definitions with Google's served tools/list.
import { readFileSync } from 'node:fs';
import { toolDefinitions } from '<repo>/src/lib/server.ts';
import { update_spreadsheet } from '<repo>/src/sheets/tools/update_spreadsheet/index.ts';
const services = ['gmail','calendar','drive','docs','sheets','slides','tasks','chat'];
const served = (s: string) => JSON.parse(readFileSync('<scratch>/served-' + s + '.json','utf8')).result.tools as any[];

// 1. update_spreadsheet: emitted definition vs served definition
const [emitted] = toolDefinitions({ update_spreadsheet } as any) as any[];
const g = served('sheets').find((t) => t.name === 'update_spreadsheet');
console.log('## update_spreadsheet: emitted by the suite at this head');
console.log(JSON.stringify(emitted, null, 2));
console.log('\n## update_spreadsheet: served by https://sheetsmcp.googleapis.com/mcp/v1 tools/list (description truncated to 600 of ' + g.description.length + ' characters)');
console.log(JSON.stringify({ ...g, description: g.description.slice(0, 600) + ' ...[truncated]' }, null, 2));

const wc = g.inputSchema['$defs'].WriteControl;
const rows: [string, unknown, unknown][] = [
  ['name', emitted.name, g.name],
  ['annotations.readOnlyHint', emitted.annotations.readOnlyHint, g.annotations.readOnlyHint],
  ['annotations.destructiveHint', emitted.annotations.destructiveHint, g.annotations.destructiveHint],
  ['annotations.idempotentHint', emitted.annotations.idempotentHint, g.annotations.idempotentHint],
  ['annotations.openWorldHint', emitted.annotations.openWorldHint, g.annotations.openWorldHint],
  ['input property names', Object.keys(emitted.inputSchema.properties).sort(), Object.keys(g.inputSchema.properties).sort()],
  ['input required', emitted.inputSchema.required, g.inputSchema.required],
  ['input spreadsheetId.type', emitted.inputSchema.properties.spreadsheetId.type, g.inputSchema.properties.spreadsheetId.type],
  ['input requests.type', emitted.inputSchema.properties.requests.type, g.inputSchema.properties.requests.type],
  ['input requests.items.type', emitted.inputSchema.properties.requests.items.type, g.inputSchema.properties.requests.items.type],
  ['input requests.items has properties', 'properties' in emitted.inputSchema.properties.requests.items, 'properties' in g.inputSchema.properties.requests.items],
  ['input writeControl property names', Object.keys(emitted.inputSchema.properties.writeControl.properties), Object.keys(wc.properties)],
  ['input writeControl.requiredRevisionId.type', emitted.inputSchema.properties.writeControl.properties.requiredRevisionId.type, wc.properties.requiredRevisionId.type],
  ['input writeControl required', emitted.inputSchema.properties.writeControl.required ?? null, wc.required ?? null],
  ['input wrapper additionalProperties', emitted.inputSchema.additionalProperties ?? null, g.inputSchema.additionalProperties ?? null],
  ['input writeControl additionalProperties', emitted.inputSchema.properties.writeControl.additionalProperties ?? null, wc.additionalProperties ?? null],
  ['output property names', Object.keys(emitted.outputSchema.properties), Object.keys(g.outputSchema.properties)],
  ['output content.type', emitted.outputSchema.properties.content.type, g.outputSchema.properties.content.type],
  ['output content has properties', 'properties' in emitted.outputSchema.properties.content, 'properties' in g.outputSchema.properties.content],
  ['output required', emitted.outputSchema.required ?? null, g.outputSchema.required ?? null],
  ['description', emitted.description, '(' + g.description.length + ' characters; begins) ' + g.description.slice(0, 200)],
  ['description spreadsheetId', emitted.inputSchema.properties.spreadsheetId.description, g.inputSchema.properties.spreadsheetId.description],
  ['description requests', emitted.inputSchema.properties.requests.description, g.inputSchema.properties.requests.description],
  ['description writeControl', emitted.inputSchema.properties.writeControl.description, g.inputSchema.properties.writeControl.description],
  ['description requiredRevisionId', emitted.inputSchema.properties.writeControl.properties.requiredRevisionId.description, wc.properties.requiredRevisionId.description],
  ['description content', emitted.outputSchema.properties.content.description, g.outputSchema.properties.content.description],
];
console.log('\n## Field-by-field: suite vs served');
for (const [k, a, b] of rows) {
  const same = JSON.stringify(a) === JSON.stringify(b);
  console.log((same ? 'SAME  ' : 'DIFFER') + ' ' + k);
  if (!same) { console.log('         suite : ' + JSON.stringify(a)); console.log('         served: ' + JSON.stringify(b)); }
}

// 2. Practice across the shipped tool registries: is a tool description the served text verbatim?
console.log('\n## Shipped tools: suite description vs served description, by service');
let total = 0, verbatim = 0;
for (const s of services) {
  const { tools } = await import('<repo>/src/' + s + '/tools/registry.ts');
  const defs = toolDefinitions(tools) as any[];
  const byName = new Map(served(s).map((t) => [t.name, t]));
  let n = 0, v = 0; const lens: string[] = [];
  for (const d of defs) {
    const t = byName.get(d.name); if (!t) { lens.push(d.name + ': not served'); continue; }
    n++; if (d.description === t.description) v++;
    lens.push(d.name + ': suite ' + d.description.length + ' chars, served ' + t.description.length + ' chars' + (d.description === t.description ? ' (verbatim)' : ''));
  }
  total += n; verbatim += v;
  console.log(s + ': ' + defs.length + ' shipped tools, ' + n + ' matched by name, ' + v + ' verbatim');
  for (const l of lens) console.log('  ' + l);
}
console.log('TOTAL: ' + total + ' shipped tools matched by name; ' + verbatim + ' carry the served description verbatim');
