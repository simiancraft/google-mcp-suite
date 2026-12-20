// Read-only comparison of three definitions for each of batch_clear_values and append_values:
//   1. what this server emits in tools/list (the built stdio bin, captured by served-surface.mjs),
//   2. what Google's Sheets MCP server sends in tools/list (fetched with no credentials), and
//   3. the tool's reference page (the .md.txt form, fetched with accept-language: en).
// Every difference is printed, including the ones this server makes on purpose.
// Run: node contract-vs-google.mjs <head-tools-list.json> <google served tools/list json> <dir holding page-<name>.md.txt>
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const [emittedPath, servedPath, pagesDir] = process.argv.slice(2);
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const emittedFile = JSON.parse(readFileSync(emittedPath, 'utf8'));
const servedRaw = readFileSync(servedPath, 'utf8');
const served = JSON.parse(servedRaw).result.tools;
const emitted = emittedFile.tools;
const j = (v) => JSON.stringify(v);
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
};
const note = (text) => console.log(`NOTE  ${text}`);
const NAMES = ['batch_clear_values', 'append_values'];
const HINTS = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'];
// Google's field text as this suite transcribes it: no leading "Required. " marker, Markdown links reduced to their text.
const plain = (text) => text.replace(/^(Required|Optional)\. /, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/`([^`]+)`(?= response)/, '$1');
const words = (text) => text.replace(/[<>]/g, '').split(/\s+/).filter(Boolean).join(' ');

console.log('# batch_clear_values and append_values: emitted by this server, served by Google, and published on the reference pages');
console.log(`captured: ${new Date().toISOString()}`);
console.log(`emitted: tools/list of node dist/sheets/index.js at ${emittedFile.commit}`);
console.log(`served: POST https://sheetsmcp.googleapis.com/mcp/v1 tools/list, no credentials; body sha256 ${sha256(servedRaw)}`);
console.log(`Google serves ${served.length} tools: ${j(served.map((t) => t.name))}`);
const mcpSourced = emitted.filter((t) => t._meta?.['com.simiancraft.google-mcp/source']?.includes('/reference/mcp/tools_list/')).map((t) => t.name);
console.log(`emitted entries whose source is a tools_list page: ${j(mcpSourced)}`);
check('each is a name Google serves, in the order Google lists them', j(served.map((t) => t.name).filter((n) => mcpSourced.includes(n))) === j(mcpSourced));
const index = readFileSync(`${pagesDir}/page-index.md.txt`, 'utf8');
// The index page's /mcp/v1 row lists the toolset as " - name - name ...".
const indexRow = index.split('\n').find((l) => l.startsWith('| /mcp/v1 |')) ?? '';
const indexOrder = [...indexRow.matchAll(/ - ([a-z_]+)/g)].map((m) => m[1]);
console.log(`the toolset index page lists: ${j(indexOrder)}`);
check('the index page lists the tools in the order Google serves them', j(indexOrder) === j(served.map((t) => t.name)));
const restNames = emitted.map((t) => t.name).filter((n) => n.startsWith('rest_'));
console.log(`emitted names starting with rest_: ${j(restNames)}`);
check('no rest_ name is one Google serves', restNames.every((n) => !served.some((t) => t.name === n)));

for (const name of NAMES) {
  console.log(`\n## ${name}`);
  const e = emitted.find((t) => t.name === name);
  const g = served.find((t) => t.name === name);
  const page = readFileSync(`${pagesDir}/page-${name}.md.txt`, 'utf8');
  console.log(`reference page: ${page.length} characters, sha256 ${sha256(page)}`);

  console.log('### provenance');
  const source = e._meta['com.simiancraft.google-mcp/source'];
  check(`_meta source is the tool's reference page`, source === `https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/${name}`, source);
  check('the page is the page of this tool', page.includes(`## Tool: \`${name}\``));

  console.log('### description');
  if (e.description === g.description) check('emitted description equals the served description exactly', true);
  else {
    check('emitted description equals the served description once the one trailing newline Google sends is dropped', e.description === g.description.replace(/\n$/, '') && g.description.endsWith('\n') && !g.description.endsWith('\n\n'));
    note(`not byte-identical: Google's description ends with "\\n" (${g.description.length} characters), the emitted one does not (${e.description.length} characters)`);
  }
  const start = page.indexOf(`## Tool: \`${name}\``) + `## Tool: \`${name}\``.length;
  const end = page.indexOf('The following code sample');
  check('emitted description equals the page text word for word (whitespace and the page\'s <> around the link aside)', words(page.slice(start, end)) === words(e.description));

  console.log('### hints');
  check('the four emitted hints equal the four served hints', HINTS.every((h) => e.annotations[h] === g.annotations[h]), j(e.annotations));
  const line = page.split('\n').find((l) => l.startsWith('Destructive Hint:'));
  const yes = (label) => new RegExp(`${label} Hint: ✅`).test(line);
  check('the four emitted hints equal the page\'s Tool Annotations line', e.annotations.destructiveHint === yes('Destructive') && e.annotations.idempotentHint === yes('Idempotent') && e.annotations.readOnlyHint === yes('Read Only') && e.annotations.openWorldHint === yes('Open World'), line);
  note(`Google also serves annotations.title ${j(g.annotations.title)}; this server emits no title on any operation`);

  console.log('### input');
  const ep = e.inputSchema.properties;
  const gp = g.inputSchema.properties;
  check('same input property names', j(Object.keys(ep).sort()) === j(Object.keys(gp).sort()), j(Object.keys(ep)));
  check('same required list, in the same order', j(e.inputSchema.required) === j(g.inputSchema.required), j(e.inputSchema.required));
  check('same type for each input property', Object.keys(gp).every((k) => ep[k].type === gp[k].type));
  note(`emitted input additionalProperties: ${j(e.inputSchema.additionalProperties)}; served: ${j(g.inputSchema.additionalProperties)} (absent). An unknown argument is refused here by name.`);
  note(`served input description ${j(g.inputSchema.description)}; emitted: ${j(e.inputSchema.description)} (absent)`);
  for (const k of Object.keys(gp)) {
    const want = plain(gp[k].description);
    if (ep[k].description === want) check(`${k}: emitted field text equals the served text (Required marker and link markup aside)`, true);
    else if (ep[k].description.startsWith(`${want} `)) {
      check(`${k}: emitted field text starts with the served text (Required marker and link markup aside)`, true);
      note(`${k}: this server appends: ${j(ep[k].description.slice(want.length + 1))}`);
    } else check(`${k}: emitted field text equals the served text`, false, `${j(ep[k].description)} against ${j(want)}`);
    check(`${k}: the page carries the same field text`, words(page).includes(words(gp[k].description.replace(/\]\(([^)]+)\)/g, (_m, url) => `](${url.replace('#', '.md.txt#')})`))) || words(page).includes(words(gp[k].description)));
    if (gp[k].type === 'array') {
      check(`${k}: the same items type on both sides`, ep[k].items.type === gp[k].items.type, `${ep[k].items.type}`);
      for (const bound of ['minItems', 'maxItems']) check(`${k}: no ${bound} on either side`, !(bound in ep[k]) && !(bound in gp[k]));
      if (gp[k].items.type === 'array') note(`${k}: served cell schema ${j(gp[k].items.items)} (untyped); emitted cell schema ${j(ep[k].items.items)}`);
    }
  }

  console.log('### output');
  const eo = e.outputSchema;
  const go = g.outputSchema;
  check('same output property names', j(Object.keys(eo.properties).sort()) === j(Object.keys(go.properties).sort()), j(Object.keys(eo.properties)));
  check('neither side requires an output member', eo.required === undefined && go.required === undefined);
  check('same type for each output property', Object.keys(go.properties).every((k) => eo.properties[k].type === go.properties[k].type));
  for (const k of Object.keys(go.properties)) {
    const theirs = plain(go.properties[k].description);
    const ours = eo.properties[k].description;
    note(`${k}: emitted ${j(ours)}`);
    note(`${k}: served  ${j(go.properties[k].description)}`);
    const stem = theirs.replace(', plus a `status` field.', '');
    check(`${k}: the served text ends ", plus a \`status\` field."; the emitted text starts with the served sentence up to that point and does not mention status`, theirs.endsWith(', plus a `status` field.') && words(ours).startsWith(words(stem)) && !ours.includes('status'));
    note(`${k}: this server continues the sentence with: ${j(ours.slice(stem.length))}`);
  }
  check('content is an open object on both sides', eo.properties.content.type === 'object' && j(eo.properties.content.additionalProperties) === '{}' && typeof go.properties.content.additionalProperties === 'object');
  note(`emitted output additionalProperties: ${j(eo.additionalProperties)}; served: ${j(go.additionalProperties)} (absent)`);
}
console.log(`\n${failures} FAIL lines.`);
process.exit(failures ? 1 : 0);
