// Compare the list_picked_media_items wire definition, as the built server
// emits it, with Google's public Photos Picker discovery document.
//
// Run from the repository root after `bun run build`:
//   bun compare-discovery.mjs [path-to-saved-discovery.json]
// With no argument the discovery document is fetched live from
//   https://photospicker.googleapis.com/$discovery/rest?version=v1
// (public, unauthenticated). Exits non-zero on any mismatch.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = (file) => import(pathToFileURL(resolve(file)).href);
const { toolDefinitions } = await load('dist/lib/server.js');
const { service } = await load('dist/photos/service.js');
const saved = process.argv[2];
const discovery = saved
  ? JSON.parse(readFileSync(saved, 'utf8'))
  : await (await fetch('https://photospicker.googleapis.com/$discovery/rest?version=v1')).json();
const tool = toolDefinitions(service.operations).find((entry) => entry.name === 'list_picked_media_items');
const method = discovery.resources.mediaItems.methods.list;

const rows = [];
let mismatches = 0;
const row = (where, google, wire, verdict) => {
  if (verdict.startsWith('MISMATCH')) mismatches++;
  rows.push(`| ${where} | ${google} | ${wire} | ${verdict} |`);
};
const unspecified = (value) => value === 'UNSPECIFIED' || value.endsWith('_UNSPECIFIED');
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

// Request: method, URL, and query parameters. The method and URL are read
// from the request the built handler really makes, through a recording client.
const { handler } = await load('dist/photos/methods/list_picked_media_items/handler.js');
let sent;
await handler({ request: async (options) => ((sent = options), { data: {} }) }, { sessionId: 's1' });
const googleUrl = `${discovery.rootUrl}${discovery.servicePath}${method.path}`;
row('HTTP method', method.httpMethod, `${sent.method} (observed from the handler)`, method.httpMethod === sent.method ? 'match' : 'MISMATCH');
row('URL', googleUrl, `${sent.url} (observed from the handler)`, googleUrl === sent.url ? 'match' : 'MISMATCH');
row(
  'query parameter names sent',
  'sessionId (required)',
  `${Object.keys(sent.params).join(', ')} (observed with only sessionId given)`,
  same(Object.keys(sent.params), ['sessionId']) ? 'match' : 'MISMATCH',
);
const wireParams = Object.keys(tool.inputSchema.properties);
row(
  'query parameters',
  Object.keys(method.parameters).sort().join(', '),
  wireParams.sort().join(', '),
  same(Object.keys(method.parameters), wireParams) ? 'match: same names, nothing added' : 'MISMATCH',
);
for (const [name, parameter] of Object.entries(method.parameters)) {
  const wire = tool.inputSchema.properties[name];
  row(
    `parameter ${name}`,
    `${parameter.type}, ${parameter.location}`,
    `${wire?.type}${wire?.minimum === undefined ? '' : `, ${wire.minimum}..${wire.maximum}`}`,
    wire?.type === parameter.type ? 'match' : 'MISMATCH',
  );
}
row(
  'additional input keys',
  'n/a',
  `additionalProperties: ${tool.inputSchema.additionalProperties}`,
  tool.inputSchema.additionalProperties === false ? 'match: strict input' : 'MISMATCH',
);

// Response: walk Google's schema and the wire output schema together.
const walk = (where, googleName, wire) => {
  const google = discovery.schemas[googleName];
  const googleKeys = Object.keys(google.properties);
  const wireKeys = Object.keys(wire.properties);
  row(
    `${where} fields`,
    googleKeys.sort().join(', '),
    wireKeys.sort().join(', '),
    same(googleKeys, wireKeys) ? 'match: same field names' : 'MISMATCH',
  );
  for (const key of googleKeys) {
    const g = google.properties[key];
    const w = wire.properties[key];
    if (!w) continue;
    if (g.$ref) {
      row(`${where}.${key}`, `$ref ${g.$ref}`, w.type, w.type === 'object' ? 'match' : 'MISMATCH');
      walk(`${where}.${key}`, g.$ref, w);
    } else if (g.type === 'array') {
      row(`${where}.${key}`, `array of ${g.items.$ref}`, `${w.type} of ${w.items.type}`, w.type === 'array' ? 'match' : 'MISMATCH');
      walk(`${where}.${key}[]`, g.items.$ref, w.items);
    } else if (g.enum) {
      const kept = g.enum.filter((value) => !unspecified(value));
      row(
        `${where}.${key}`,
        `enum ${g.enum.join(', ')}`,
        `enum ${w.enum?.join(', ')}`,
        same(kept, w.enum ?? []) ? 'match: every value but the unspecified one' : 'MISMATCH',
      );
    } else {
      row(
        `${where}.${key}`,
        `${g.type}${g.format ? ` (${g.format})` : ''}`,
        `${w.type}${w.format ? ` (${w.format})` : ''}`,
        g.type === w.type ? 'match' : 'MISMATCH',
      );
    }
  }
};
walk('response', method.response.$ref, tool.outputSchema);

console.log(`Discovery document: ${discovery.id}, revision ${discovery.revision}${saved ? ' (saved copy)' : ' (fetched live)'}`);
console.log(`Wire definition: list_picked_media_items from dist/photos/service.js\n`);
console.log('| What | Google discovery | Wire definition | Result |');
console.log('| --- | --- | --- | --- |');
console.log(rows.join('\n'));
console.log(`\n${rows.length} comparisons, ${mismatches} mismatches.`);
console.log(`\nGoogle's own description of the method, verbatim:\n> ${method.description}`);
console.log(`\nGoogle's own description of pageSize, verbatim:\n> ${method.parameters.pageSize.description}`);
process.exit(mismatches ? 1 : 0);
